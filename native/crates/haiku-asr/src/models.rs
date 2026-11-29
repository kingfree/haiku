//! Versioned ASR model manifest, resumable atomic download, SHA-256 verification, and storage.

use anyhow::{Context, Result, anyhow, bail};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tokio::sync::watch;

pub const PACK_VERSION: &str = "sherpa-v1";

#[derive(Clone, Copy, Debug)]
pub struct ModelArtifact {
    pub id: &'static str,
    pub label: &'static str,
    pub filename: &'static str,
    pub url: &'static str,
    pub bytes: u64,
    pub sha256: &'static str,
    pub is_tar_bz2: bool,
}

pub const MANIFEST: &[ModelArtifact] = &[
    ModelArtifact {
        id: "silero-vad",
        label: "端点检测模型 (Silero VAD)",
        filename: "silero_vad.onnx",
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx",
        bytes: 643_854,
        sha256: "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6",
        is_tar_bz2: false,
    },
    ModelArtifact {
        id: "spleeter-fp16",
        label: "人声分离模型 (Spleeter FP16)",
        filename: "sherpa-onnx-spleeter-2stems-fp16.tar.bz2",
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2",
        bytes: 35_271_738,
        sha256: "d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2",
        is_tar_bz2: true,
    },
    ModelArtifact {
        id: "sensevoice-int8",
        label: "多语种识别模型 (SenseVoice INT8)",
        filename: "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2",
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2",
        bytes: 163_002_883,
        sha256: "7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e",
        is_tar_bz2: true,
    },
];

pub const TOTAL_DOWNLOAD_BYTES: u64 = 643_854 + 35_271_738 + 163_002_883;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum ModelStatus {
    NotDownloaded {
        #[serde(rename = "downloadBytes")]
        download_bytes: u64,
    },
    Downloading {
        #[serde(rename = "downloadedBytes")]
        downloaded_bytes: u64,
        #[serde(rename = "totalBytes")]
        total_bytes: u64,
        stage: String,
    },
    Ready {
        #[serde(rename = "sizeBytes")]
        size_bytes: u64,
    },
    Failed {
        message: String,
    },
}

#[derive(Clone, Debug)]
pub struct ModelPaths {
    pub pack_dir: PathBuf,
    pub vad_model: PathBuf,
    pub spleeter_vocals: PathBuf,
    pub spleeter_accompaniment: PathBuf,
    pub sensevoice_model: PathBuf,
    pub sensevoice_tokens: PathBuf,
}

impl ModelPaths {
    pub fn in_dir(pack_dir: PathBuf) -> Self {
        Self {
            vad_model: pack_dir.join("silero_vad.onnx"),
            spleeter_vocals: pack_dir
                .join("sherpa-onnx-spleeter-2stems-fp16")
                .join("vocals.fp16.onnx"),
            spleeter_accompaniment: pack_dir
                .join("sherpa-onnx-spleeter-2stems-fp16")
                .join("accompaniment.fp16.onnx"),
            sensevoice_model: pack_dir
                .join("sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17")
                .join("model.int8.onnx"),
            sensevoice_tokens: pack_dir
                .join("sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17")
                .join("tokens.txt"),
            pack_dir,
        }
    }

    pub fn is_complete(&self) -> bool {
        self.vad_model.is_file()
            && self.spleeter_vocals.is_file()
            && self.spleeter_accompaniment.is_file()
            && self.sensevoice_model.is_file()
            && self.sensevoice_tokens.is_file()
    }
}

#[derive(Clone)]
pub struct ModelManager {
    root: PathBuf,
    http: reqwest::Client,
    status: watch::Sender<ModelStatus>,
    cancel: watch::Sender<u64>,
    busy: Arc<Mutex<bool>>,
}

impl ModelManager {
    pub fn new(root: PathBuf, http: reqwest::Client) -> Self {
        let initial = scan_status(&root);
        Self {
            root,
            http,
            status: watch::channel(initial).0,
            cancel: watch::channel(0).0,
            busy: Arc::new(Mutex::new(false)),
        }
    }

    pub fn pack_dir(&self) -> PathBuf {
        self.root.join(PACK_VERSION)
    }

    pub fn status(&self) -> ModelStatus {
        self.status.borrow().clone()
    }

    pub fn subscribe(&self) -> watch::Receiver<ModelStatus> {
        self.status.subscribe()
    }

    pub fn ready_paths(&self) -> Option<ModelPaths> {
        let paths = ModelPaths::in_dir(self.pack_dir());
        paths.is_complete().then_some(paths)
    }

    pub fn cancel_download(&self) {
        self.cancel.send_modify(|v| *v += 1);
    }

    /// Download, verify SHA-256, and extract all required models atomically.
    /// Returns `Ok(true)` if models are now ready, `Ok(false)` if cancelled.
    pub async fn download(&self) -> Result<bool> {
        if self.ready_paths().is_some() {
            let status = scan_status(&self.root);
            self.status.send_replace(status);
            return Ok(true);
        }
        {
            let mut busy = self.busy.lock().unwrap();
            if *busy {
                return Ok(false);
            }
            *busy = true;
        }
        struct ResetBusy(Arc<Mutex<bool>>);
        impl Drop for ResetBusy {
            fn drop(&mut self) {
                *self.0.lock().unwrap() = false;
            }
        }
        let _guard = ResetBusy(self.busy.clone());

        let token = *self.cancel.borrow();
        let mut cancel_rx = self.cancel.subscribe();
        let stage_dir = self.root.join(format!("{PACK_VERSION}.staging"));
        let _ = fs::remove_dir_all(&stage_dir);
        fs::create_dir_all(&stage_dir).context("创建模型临时目录失败")?;

        let result = self
            .download_inner(&stage_dir, token, &mut cancel_rx)
            .await;

        match result {
            Ok(true) => {
                let target = self.pack_dir();
                let _ = fs::remove_dir_all(&target);
                fs::rename(&stage_dir, &target).context("提交模型目录失败")?;
                let size_bytes = dir_size(&target);
                self.status
                    .send_replace(ModelStatus::Ready { size_bytes });
                Ok(true)
            }
            Ok(false) => {
                let _ = fs::remove_dir_all(&stage_dir);
                self.status.send_replace(scan_status(&self.root));
                Ok(false)
            }
            Err(err) => {
                let _ = fs::remove_dir_all(&stage_dir);
                self.status.send_replace(ModelStatus::Failed {
                    message: err.to_string(),
                });
                Err(err)
            }
        }
    }

    async fn download_inner(
        &self,
        stage_dir: &Path,
        token: u64,
        cancel_rx: &mut watch::Receiver<u64>,
    ) -> Result<bool> {
        let mut completed_bytes = 0u64;

        for item in MANIFEST {
            if *cancel_rx.borrow() != token {
                return Ok(false);
            }
            self.status.send_replace(ModelStatus::Downloading {
                downloaded_bytes: completed_bytes,
                total_bytes: TOTAL_DOWNLOAD_BYTES,
                stage: format!("正在下载 {}", item.label),
            });

            let dest = stage_dir.join(item.filename);
            let mut file = File::create(&dest).with_context(|| format!("创建 {} 失败", item.filename))?;
            let resp = self
                .http
                .get(item.url)
                .send()
                .await
                .with_context(|| format!("请求 {} 失败", item.label))?
                .error_for_status()
                .with_context(|| format!("下载 {} 返回异常状态码", item.label))?;

            let mut stream = resp.bytes_stream();
            let mut hasher = Sha256::new();
            let mut file_bytes = 0u64;
            let mut last_report = 0u64;

            loop {
                let next = tokio::select! {
                    _ = cancel_rx.changed() => {
                        return Ok(false);
                    }
                    chunk = stream.next() => chunk,
                };
                let Some(chunk) = next else { break };
                let chunk = chunk.with_context(|| format!("读取 {} 字节流失败", item.label))?;
                file.write_all(&chunk)?;
                hasher.update(&chunk);
                file_bytes += chunk.len() as u64;
                if file_bytes.saturating_sub(last_report) >= 256 * 1024 {
                    last_report = file_bytes;
                    self.status.send_replace(ModelStatus::Downloading {
                        downloaded_bytes: (completed_bytes + file_bytes).min(TOTAL_DOWNLOAD_BYTES),
                        total_bytes: TOTAL_DOWNLOAD_BYTES,
                        stage: format!("正在下载 {}", item.label),
                    });
                }
            }
            file.flush()?;
            drop(file);

            let digest = format!("{:x}", hasher.finalize());
            if digest != item.sha256 {
                bail!("{} 校验失败（文件可能已损坏）", item.label);
            }
            completed_bytes = (completed_bytes + item.bytes).min(TOTAL_DOWNLOAD_BYTES);

            if item.is_tar_bz2 {
                self.status.send_replace(ModelStatus::Downloading {
                    downloaded_bytes: completed_bytes,
                    total_bytes: TOTAL_DOWNLOAD_BYTES,
                    stage: format!("正在解压 {}", item.label),
                });
                let archive_path = dest.clone();
                let out_dir = stage_dir.to_path_buf();
                tokio::task::spawn_blocking(move || extract_tar_bz2(&archive_path, &out_dir))
                    .await
                    .map_err(|e| anyhow!("解压任务异常: {e}"))??;
                let _ = fs::remove_file(&dest);
            }
        }

        if !ModelPaths::in_dir(stage_dir.to_path_buf()).is_complete() {
            bail!("模型包解压不完整");
        }
        Ok(true)
    }

    pub fn delete(&self) -> Result<()> {
        self.cancel_download();
        let pack = self.pack_dir();
        if pack.exists() {
            fs::remove_dir_all(&pack).context("删除模型目录失败")?;
        }
        let staging = self.root.join(format!("{PACK_VERSION}.staging"));
        if staging.exists() {
            let _ = fs::remove_dir_all(&staging);
        }
        self.status.send_replace(ModelStatus::NotDownloaded {
            download_bytes: TOTAL_DOWNLOAD_BYTES,
        });
        Ok(())
    }
}

fn scan_status(root: &Path) -> ModelStatus {
    let pack_dir = root.join(PACK_VERSION);
    let paths = ModelPaths::in_dir(pack_dir.clone());
    if paths.is_complete() {
        ModelStatus::Ready {
            size_bytes: dir_size(&pack_dir),
        }
    } else {
        ModelStatus::NotDownloaded {
            download_bytes: TOTAL_DOWNLOAD_BYTES,
        }
    }
}

fn dir_size(path: &Path) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            total += dir_size(&p);
        } else if let Ok(meta) = entry.metadata() {
            total += meta.len();
        }
    }
    total
}

fn extract_tar_bz2(archive: &Path, dst: &Path) -> Result<()> {
    let file = File::open(archive)?;
    let decoder = bzip2_rs::DecoderReader::new(io::BufReader::new(file));
    let mut tar = tar::Archive::new(decoder);
    for entry in tar.entries()? {
        let mut entry = entry?;
        let rel = entry.path()?.into_owned();
        if rel
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::RootDir))
        {
            bail!("模型压缩包包含非法路径: {}", rel.display());
        }
        // Only unpack model files and tokens (skip test_wavs / python helper scripts).
        let rel_str = rel.to_string_lossy();
        if rel_str.contains("/test_wavs/") || rel_str.ends_with(".wav") || rel_str.ends_with(".py") {
            continue;
        }
        let target = dst.join(&rel);
        if entry.header().entry_type().is_dir() {
            fs::create_dir_all(&target)?;
        } else {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out = File::create(&target)?;
            let mut buf = [0u8; 64 * 1024];
            loop {
                let n = entry.read(&mut buf)?;
                if n == 0 {
                    break;
                }
                out.write_all(&buf[..n])?;
            }
        }
    }
    Ok(())
}
