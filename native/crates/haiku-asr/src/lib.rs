pub mod decoder;
pub mod models;
pub mod postprocess;
pub mod protocol;
pub mod supervisor;

use anyhow::{Result, anyhow};
use haiku_audio::player::AudioSourceHandle;
use models::ModelManager;
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
use supervisor::{JobConfig, JobUpdate, WorkerSupervisor};
use tokio::sync::{mpsc, watch};

/// High-level coordinator owning on-demand model downloads and the lazy `haiku-asr-worker` supervisor.
pub struct AsrService {
    models: ModelManager,
    supervisor: Arc<WorkerSupervisor>,
}

impl AsrService {
    pub fn new(models_root: PathBuf, http: reqwest::Client) -> Arc<Self> {
        Arc::new(Self {
            models: ModelManager::new(models_root, http),
            supervisor: WorkerSupervisor::new(None),
        })
    }

    pub fn models(&self) -> &ModelManager {
        &self.models
    }

    pub fn is_ready(&self) -> bool {
        self.models.any_ready()
    }

    pub fn is_model_ready(&self, model_id: &str) -> bool {
        self.models.is_model_ready(model_id)
    }

    pub async fn shutdown(&self) {
        self.supervisor.shutdown().await;
    }

    /// Decode `source` in overlapping 30s windows on a background blocking thread and stream chunks
    /// through `haiku-asr-worker`, invoking `on_update` on every incremental batch.
    pub async fn transcribe_stream<F>(
        &self,
        source: AudioSourceHandle,
        model: String,
        language: String,
        separate_vocals: bool,
        mut cancel_rx: watch::Receiver<bool>,
        on_update: F,
    ) -> Result<bool>
    where
        F: FnMut(JobUpdate),
    {
        let model = models::normalize_model_id(&model).to_string();
        let paths = self
            .models
            .ready_paths_for(&model)
            .ok_or_else(|| anyhow!("所选离线语音识别模型尚未下载"))?;
        let cancel_flag = Arc::new(AtomicBool::new(*cancel_rx.borrow()));
        let cancel_watcher = {
            let flag = cancel_flag.clone();
            let mut rx = cancel_rx.clone();
            tokio::spawn(async move {
                while rx.changed().await.is_ok() {
                    if *rx.borrow() {
                        flag.store(true, Ordering::Release);
                        break;
                    }
                }
            })
        };

        let (tx, rx) = mpsc::channel(2);
        let decode_cancel = cancel_flag.clone();
        let decode_task = tokio::task::spawn_blocking(move || {
            decoder::stream_audio_chunks(source, separate_vocals, decode_cancel, tx)
        });

        let config = JobConfig {
            model,
            language,
            separate_vocals,
            sample_rate: if separate_vocals {
                decoder::SEP_TARGET_RATE
            } else {
                decoder::DIRECT_TARGET_RATE
            },
            channels: if separate_vocals { 2 } else { 1 },
        };

        let job_res = self
            .supervisor
            .run_job(&paths.pack_dir, config, rx, cancel_rx.clone(), on_update)
            .await;

        cancel_flag.store(true, Ordering::Release);
        cancel_watcher.abort();
        let decode_res = decode_task.await;

        if *cancel_rx.borrow_and_update() {
            return Ok(false);
        }
        match (job_res, decode_res) {
            (Ok(completed), Ok(Ok(()))) => Ok(completed),
            (Err(e), _) => Err(e),
            (Ok(_), Ok(Err(e))) => Err(e),
            (Ok(_), Err(e)) => Err(anyhow!("音频解码任务异常: {e}")),
        }
    }
}

#[cfg(test)]
mod e2e_tests {
    use super::*;
    use std::time::Instant;

    /// Real-audio end-to-end test; run with:
    /// `HAIKU_ASR_E2E_AUDIO=/path/to/song.m4a HAIKU_ASR_E2E_MODELS=/path/to/models_root HAIKU_ASR_WORKER=/path/to/haiku-asr-worker cargo test -p haiku-asr -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "requires local audio file, downloaded models, and built haiku-asr-worker"]
    async fn real_audio_streaming_e2e() {
        let audio_path = std::env::var("HAIKU_ASR_E2E_AUDIO").expect("HAIKU_ASR_E2E_AUDIO");
        let models_root = std::env::var("HAIKU_ASR_E2E_MODELS").expect("HAIKU_ASR_E2E_MODELS");
        let lang = std::env::var("HAIKU_ASR_E2E_LANG").unwrap_or_else(|_| "auto".into());
        let model = std::env::var("HAIKU_ASR_E2E_MODEL").unwrap_or_else(|_| "sensevoice".into());
        let service = AsrService::new(PathBuf::from(models_root), reqwest::Client::new());
        assert!(service.is_model_ready(&model), "model {model} not ready");

        let source = AudioSourceHandle::LocalFile {
            path: PathBuf::from(audio_path),
            generation: 1,
        };
        let (_cancel_tx, cancel_rx) = watch::channel(false);
        let t0 = Instant::now();
        let mut first_partial = None;
        let mut lines = Vec::new();
        let ok = service
            .transcribe_stream(source, model, lang, true, cancel_rx, |update| match update {
                JobUpdate::Partial {
                    covered_secs,
                    lines: batch,
                } => {
                    if first_partial.is_none() {
                        first_partial = Some(t0.elapsed());
                    }
                    println!(
                        "partial covered={covered_secs:.1}s (+{} lines) at {:.2}s",
                        batch.len(),
                        t0.elapsed().as_secs_f64()
                    );
                    lines.extend(batch);
                }
                JobUpdate::Done {
                    covered_secs,
                    lines: batch,
                } => {
                    println!(
                        "done covered={covered_secs:.1}s (+{} lines) at {:.2}s",
                        batch.len(),
                        t0.elapsed().as_secs_f64()
                    );
                    lines.extend(batch);
                }
            })
            .await
            .expect("transcribe_stream");
        assert!(ok);
        assert!(!lines.is_empty());
        let lrc = postprocess::render_enhanced_lrc(&lines);
        let parsed = haiku_lyrics::parse(&lrc);
        assert!(parsed.synced);
        assert_eq!(parsed.lines.len(), lines.len());
        println!(
            "E2E total={:.2}s first_partial={:.2}s lines={}",
            t0.elapsed().as_secs_f64(),
            first_partial.unwrap_or_default().as_secs_f64(),
            lines.len()
        );
        for l in lines.iter().take(28) {
            println!("  [{:06.2}..{:06.2}] {} ({} words)", l.at, l.end, l.text, l.words.len());
        }
        service.shutdown().await;
    }
}

