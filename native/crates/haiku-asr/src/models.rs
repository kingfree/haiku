//! Versioned multi-model ASR manifest (`sensevoice` / `qwen3`) with shared VAD + Spleeter base,
//! resumable atomic download, SHA-256 verification, and independent per-model deletion.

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
pub const MODEL_SENSEVOICE: &str = "sensevoice";
pub const MODEL_QWEN3: &str = "qwen3";

pub fn normalize_model_id(id: &str) -> &'static str {
    match id.trim() {
        MODEL_QWEN3 => MODEL_QWEN3,
        _ => MODEL_SENSEVOICE,
    }
}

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

pub const ARTIFACT_VAD: ModelArtifact = ModelArtifact {
    id: "silero-vad",
    label: "端点检测模型 (Silero VAD)",
    filename: "silero_vad.onnx",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx",
    bytes: 643_854,
    sha256: "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6",
    is_tar_bz2: false,
};

pub const ARTIFACT_SPLEETER: ModelArtifact = ModelArtifact {
    id: "spleeter-fp16",
    label: "人声分离模型 (Spleeter FP16)",
    filename: "sherpa-onnx-spleeter-2stems-fp16.tar.bz2",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2",
    bytes: 35_271_738,
    sha256: "d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2",
    is_tar_bz2: true,
};

pub const ARTIFACT_SENSEVOICE: ModelArtifact = ModelArtifact {
    id: "sensevoice-int8",
    label: "SenseVoice Small (INT8)",
    filename: "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2",
    bytes: 163_002_883,
    sha256: "7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e",
    is_tar_bz2: true,
};

pub const ARTIFACT_QWEN3: ModelArtifact = ModelArtifact {
    id: "qwen3-asr-0.6b-int8",
    label: "Qwen3-ASR 0.6B (INT8)",
    filename: "sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25.tar.bz2",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25.tar.bz2",
    bytes: 878_702_423,
    sha256: "393f8a14e2f5fb96746aaab342997a40641001fbd5bf9592a080a8329178ee96",
    is_tar_bz2: true,
};

const SPLEETER_DIR: &str = "sherpa-onnx-spleeter-2stems-fp16";
const SENSEVOICE_DIR: &str = "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17";
const QWEN3_DIR: &str = "sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25";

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

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelsStatus {
    pub sensevoice: ModelStatus,
    pub qwen3: ModelStatus,
}

impl ModelsStatus {
    pub fn get(&self, id: &str) -> &ModelStatus {
        match normalize_model_id(id) {
            MODEL_QWEN3 => &self.qwen3,
            _ => &self.sensevoice,
        }
    }

    fn get_mut(&mut self, id: &str) -> &mut ModelStatus {
        match normalize_model_id(id) {
            MODEL_QWEN3 => &mut self.qwen3,
            _ => &mut self.sensevoice,
        }
    }
}

#[derive(Clone, Debug)]
pub struct ModelPaths {
    pub pack_dir: PathBuf,
    pub vad_model: PathBuf,
    pub spleeter_dir: PathBuf,
    pub spleeter_vocals: PathBuf,
    pub spleeter_accompaniment: PathBuf,
    pub sensevoice_dir: PathBuf,
    pub sensevoice_model: PathBuf,
    pub sensevoice_tokens: PathBuf,
    pub qwen3_dir: PathBuf,
    pub qwen3_conv_frontend: PathBuf,
    pub qwen3_encoder: PathBuf,
    pub qwen3_decoder: PathBuf,
    pub qwen3_tokenizer: PathBuf,
}

impl ModelPaths {
    pub fn in_dir(pack_dir: PathBuf) -> Self {
        let spleeter_dir = pack_dir.join(SPLEETER_DIR);
        let sensevoice_dir = pack_dir.join(SENSEVOICE_DIR);
        let qwen3_dir = pack_dir.join(QWEN3_DIR);
        Self {
            vad_model: pack_dir.join("silero_vad.onnx"),
            spleeter_vocals: spleeter_dir.join("vocals.fp16.onnx"),
            spleeter_accompaniment: spleeter_dir.join("accompaniment.fp16.onnx"),
            spleeter_dir,
            sensevoice_model: sensevoice_dir.join("model.int8.onnx"),
            sensevoice_tokens: sensevoice_dir.join("tokens.txt"),
            sensevoice_dir,
            qwen3_conv_frontend: qwen3_dir.join("conv_frontend.onnx"),
            qwen3_encoder: qwen3_dir.join("encoder.int8.onnx"),
            qwen3_decoder: qwen3_dir.join("decoder.int8.onnx"),
            qwen3_tokenizer: qwen3_dir.join("tokenizer"),
            qwen3_dir,
            pack_dir,
        }
    }

    pub fn is_vad_complete(&self) -> bool {
        self.vad_model.is_file()
    }

    pub fn is_spleeter_complete(&self) -> bool {
        self.spleeter_vocals.is_file() && self.spleeter_accompaniment.is_file()
    }

    pub fn is_shared_complete(&self) -> bool {
        self.is_vad_complete() && self.is_spleeter_complete()
    }

    pub fn is_sensevoice_complete(&self) -> bool {
        self.sensevoice_model.is_file() && self.sensevoice_tokens.is_file()
    }

    pub fn is_qwen3_complete(&self) -> bool {
        self.qwen3_conv_frontend.is_file()
            && self.qwen3_encoder.is_file()
            && self.qwen3_decoder.is_file()
            && self.qwen3_tokenizer.is_dir()
    }

    pub fn is_model_complete(&self, id: &str) -> bool {
        if !self.is_shared_complete() {
            return false;
        }
        match normalize_model_id(id) {
            MODEL_QWEN3 => self.is_qwen3_complete(),
            _ => self.is_sensevoice_complete(),
        }
    }

    pub fn any_model_complete(&self) -> bool {
        self.is_shared_complete() && (self.is_sensevoice_complete() || self.is_qwen3_complete())
    }
}

#[derive(Clone)]
pub struct ModelManager {
    root: PathBuf,
    http: reqwest::Client,
    status: watch::Sender<ModelsStatus>,
    cancel: watch::Sender<u64>,
    busy: Arc<Mutex<Option<String>>>,
}

impl ModelManager {
    pub fn new(root: PathBuf, http: reqwest::Client) -> Self {
        let initial = scan_all_status(&root);
        Self {
            root,
            http,
            status: watch::channel(initial).0,
            cancel: watch::channel(0).0,
            busy: Arc::new(Mutex::new(None)),
        }
    }

    pub fn pack_dir(&self) -> PathBuf {
        self.root.join(PACK_VERSION)
    }

    pub fn status(&self) -> ModelsStatus {
        self.status.borrow().clone()
    }

    pub fn subscribe(&self) -> watch::Receiver<ModelsStatus> {
        self.status.subscribe()
    }

    pub fn ready_paths_for(&self, model_id: &str) -> Option<ModelPaths> {
        let paths = ModelPaths::in_dir(self.pack_dir());
        paths.is_model_complete(model_id).then_some(paths)
    }

    pub fn is_model_ready(&self, model_id: &str) -> bool {
        ModelPaths::in_dir(self.pack_dir()).is_model_complete(model_id)
    }

    pub fn any_ready(&self) -> bool {
        ModelPaths::in_dir(self.pack_dir()).any_model_complete()
    }

    pub fn first_ready_model(&self) -> Option<&'static str> {
        let paths = ModelPaths::in_dir(self.pack_dir());
        if paths.is_model_complete(MODEL_SENSEVOICE) {
            Some(MODEL_SENSEVOICE)
        } else if paths.is_model_complete(MODEL_QWEN3) {
            Some(MODEL_QWEN3)
        } else {
            None
        }
    }

    pub fn cancel_download(&self) {
        self.cancel.send_modify(|v| *v += 1);
    }

    /// Download, verify SHA-256, and extract shared base (if missing) + target `model_id`.
    /// Returns `Ok(true)` if the model is now ready, `Ok(false)` if cancelled or another download is active.
    pub async fn download(&self, model_id: &str) -> Result<bool> {
        let model_id = normalize_model_id(model_id);
        if self.is_model_ready(model_id) {
            self.status.send_replace(scan_all_status(&self.root));
            return Ok(true);
        }
        {
            let mut busy = self.busy.lock().unwrap();
            if busy.is_some() {
                return Ok(false);
            }
            *busy = Some(model_id.to_string());
        }
        struct ResetBusy(Arc<Mutex<Option<String>>>);
        impl Drop for ResetBusy {
            fn drop(&mut self) {
                *self.0.lock().unwrap() = None;
            }
        }
        let _guard = ResetBusy(self.busy.clone());

        let token = *self.cancel.borrow();
        let mut cancel_rx = self.cancel.subscribe();
        let stage_dir = self.root.join(format!("{PACK_VERSION}.{model_id}.staging"));
        let _ = fs::remove_dir_all(&stage_dir);
        fs::create_dir_all(&stage_dir).context("创建模型临时目录失败")?;

        let existing = ModelPaths::in_dir(self.pack_dir());
        let mut needed: Vec<ModelArtifact> = Vec::new();
        if !existing.is_vad_complete() {
            needed.push(ARTIFACT_VAD);
        }
        if !existing.is_spleeter_complete() {
            needed.push(ARTIFACT_SPLEETER);
        }
        let model_artifact = match model_id {
            MODEL_QWEN3 => ARTIFACT_QWEN3,
            _ => ARTIFACT_SENSEVOICE,
        };
        needed.push(model_artifact);

        let result = self
            .download_inner(model_id, &needed, &stage_dir, token, &mut cancel_rx)
            .await;

        match result {
            Ok(true) => {
                let target = self.pack_dir();
                fs::create_dir_all(&target).context("创建模型目录失败")?;
                commit_staged_items(&stage_dir, &target, &needed)?;
                let _ = fs::remove_dir_all(&stage_dir);
                if !ModelPaths::in_dir(target).is_model_complete(model_id) {
                    let msg = "模型包提交后完整性校验失败".to_string();
                    self.set_model_status(model_id, ModelStatus::Failed { message: msg.clone() });
                    bail!("{msg}");
                }
                self.status.send_replace(scan_all_status(&self.root));
                Ok(true)
            }
            Ok(false) => {
                let _ = fs::remove_dir_all(&stage_dir);
                self.status.send_replace(scan_all_status(&self.root));
                Ok(false)
            }
            Err(err) => {
                let _ = fs::remove_dir_all(&stage_dir);
                self.set_model_status(
                    model_id,
                    ModelStatus::Failed {
                        message: err.to_string(),
                    },
                );
                Err(err)
            }
        }
    }

    fn set_model_status(&self, model_id: &str, status: ModelStatus) {
        let mut next = self.status.borrow().clone();
        *next.get_mut(model_id) = status;
        self.status.send_replace(next);
    }

    async fn download_inner(
        &self,
        model_id: &str,
        needed: &[ModelArtifact],
        stage_dir: &Path,
        token: u64,
        cancel_rx: &mut watch::Receiver<u64>,
    ) -> Result<bool> {
        let total_bytes: u64 = needed.iter().map(|a| a.bytes).sum();
        let mut completed_bytes = 0u64;

        for item in needed {
            if *cancel_rx.borrow() != token {
                return Ok(false);
            }
            self.set_model_status(
                model_id,
                ModelStatus::Downloading {
                    downloaded_bytes: completed_bytes,
                    total_bytes,
                    stage: format!("正在下载 {}", item.label),
                },
            );

            let dest = stage_dir.join(item.filename);
            let mut file =
                File::create(&dest).with_context(|| format!("创建 {} 失败", item.filename))?;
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
                    self.set_model_status(
                        model_id,
                        ModelStatus::Downloading {
                            downloaded_bytes: (completed_bytes + file_bytes).min(total_bytes),
                            total_bytes,
                            stage: format!("正在下载 {}", item.label),
                        },
                    );
                }
            }
            file.flush()?;
            drop(file);

            let digest = format!("{:x}", hasher.finalize());
            if digest != item.sha256 {
                bail!("{} 校验失败（文件可能已损坏）", item.label);
            }
            completed_bytes = (completed_bytes + item.bytes).min(total_bytes);

            if item.is_tar_bz2 {
                self.set_model_status(
                    model_id,
                    ModelStatus::Downloading {
                        downloaded_bytes: completed_bytes,
                        total_bytes,
                        stage: format!("正在解压 {}", item.label),
                    },
                );
                let archive_path = dest.clone();
                let out_dir = stage_dir.to_path_buf();
                tokio::task::spawn_blocking(move || extract_tar_bz2(&archive_path, &out_dir))
                    .await
                    .map_err(|e| anyhow!("解压任务异常: {e}"))??;
                let _ = fs::remove_file(&dest);
            }
        }
        Ok(true)
    }

    /// Delete one specific model pack (`"sensevoice"` or `"qwen3"`).
    /// Shared VAD + Spleeter files are automatically removed once no model remains installed.
    pub fn delete(&self, model_id: &str) -> Result<()> {
        let model_id = normalize_model_id(model_id);
        if self.busy.lock().unwrap().as_deref() == Some(model_id) {
            self.cancel_download();
        }
        let paths = ModelPaths::in_dir(self.pack_dir());
        let dir = match model_id {
            MODEL_QWEN3 => &paths.qwen3_dir,
            _ => &paths.sensevoice_dir,
        };
        if dir.exists() {
            fs::remove_dir_all(dir).context("删除模型目录失败")?;
        }
        let staging = self.root.join(format!("{PACK_VERSION}.{model_id}.staging"));
        if staging.exists() {
            let _ = fs::remove_dir_all(&staging);
        }
        // Clean up shared base if no ASR model remains.
        let updated = ModelPaths::in_dir(self.pack_dir());
        if !updated.is_sensevoice_complete() && !updated.is_qwen3_complete() {
            let _ = fs::remove_file(&updated.vad_model);
            let _ = fs::remove_dir_all(&updated.spleeter_dir);
        }
        self.status.send_replace(scan_all_status(&self.root));
        Ok(())
    }
}

fn commit_staged_items(stage_dir: &Path, target_dir: &Path, items: &[ModelArtifact]) -> Result<()> {
    for item in items {
        if !item.is_tar_bz2 {
            let src = stage_dir.join(item.filename);
            let dst = target_dir.join(item.filename);
            if src.exists() {
                let _ = fs::remove_file(&dst);
                fs::rename(&src, &dst).context("提交模型文件失败")?;
            }
        } else {
            let subdir = match item.id {
                "spleeter-fp16" => SPLEETER_DIR,
                "sensevoice-int8" => SENSEVOICE_DIR,
                "qwen3-asr-0.6b-int8" => QWEN3_DIR,
                _ => continue,
            };
            let src = stage_dir.join(subdir);
            let dst = target_dir.join(subdir);
            if src.exists() {
                if dst.exists() {
                    fs::remove_dir_all(&dst)?;
                }
                fs::rename(&src, &dst).context("提交模型子目录失败")?;
            }
        }
    }
    Ok(())
}

fn scan_all_status(root: &Path) -> ModelsStatus {
    let paths = ModelPaths::in_dir(root.join(PACK_VERSION));
    let shared_missing_bytes = (if paths.is_vad_complete() {
        0
    } else {
        ARTIFACT_VAD.bytes
    }) + (if paths.is_spleeter_complete() {
        0
    } else {
        ARTIFACT_SPLEETER.bytes
    });
    let shared_disk = paths.vad_model.metadata().map(|m| m.len()).unwrap_or(0)
        + dir_size(&paths.spleeter_dir);

    let sensevoice = if paths.is_model_complete(MODEL_SENSEVOICE) {
        ModelStatus::Ready {
            size_bytes: dir_size(&paths.sensevoice_dir) + shared_disk,
        }
    } else {
        ModelStatus::NotDownloaded {
            download_bytes: ARTIFACT_SENSEVOICE.bytes + shared_missing_bytes,
        }
    };

    let qwen3 = if paths.is_model_complete(MODEL_QWEN3) {
        ModelStatus::Ready {
            size_bytes: dir_size(&paths.qwen3_dir) + shared_disk,
        }
    } else {
        ModelStatus::NotDownloaded {
            download_bytes: ARTIFACT_QWEN3.bytes + shared_missing_bytes,
        }
    };

    ModelsStatus { sensevoice, qwen3 }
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
        if rel.components().any(|c| {
            matches!(
                c,
                std::path::Component::ParentDir | std::path::Component::RootDir
            )
        }) {
            bail!("模型压缩包包含非法路径: {}", rel.display());
        }
        let rel_str = rel.to_string_lossy();
        if rel_str.contains("/test_wavs/") || rel_str.ends_with(".wav") || rel_str.ends_with(".py")
        {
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
