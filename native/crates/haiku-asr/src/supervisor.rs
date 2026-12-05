//! Lazy-spawned `haiku-asr-worker` supervisor with idle auto-shutdown and generation cancellation.

use crate::protocol::{
    AudioChunkHeader, StartJobRequest, WorkerEvent, WorkerRequest, write_request_async,
};
use anyhow::{Context, Result, anyhow, bail};
use haiku_lyrics::LyricLine;
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::{Mutex, mpsc, watch},
};

const IDLE_SHUTDOWN_TTL: Duration = Duration::from_secs(60);
const PER_CHUNK_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Clone, Debug)]
pub struct JobConfig {
    pub model: String,
    pub language: String,
    pub separate_vocals: bool,
    pub sample_rate: u32,
    pub channels: u16,
}

#[derive(Clone, Debug)]
pub enum JobUpdate {
    Partial {
        covered_secs: f64,
        lines: Vec<LyricLine>,
    },
    Done {
        covered_secs: f64,
        lines: Vec<LyricLine>,
    },
}

struct ActiveWorker {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    model_dir: PathBuf,
}

pub struct WorkerSupervisor {
    worker_bin: Option<PathBuf>,
    state: Arc<Mutex<Option<ActiveWorker>>>,
    job_seq: AtomicU64,
    idle_bump: watch::Sender<u64>,
    idle_reaper_started: Mutex<bool>,
}

impl WorkerSupervisor {
    pub fn new(worker_bin: Option<PathBuf>) -> Arc<Self> {
        Arc::new(Self {
            worker_bin,
            state: Arc::new(Mutex::new(None)),
            job_seq: AtomicU64::new(1),
            idle_bump: watch::channel(0).0,
            idle_reaper_started: Mutex::new(false),
        })
    }

    pub fn resolve_worker_bin(&self) -> Result<PathBuf> {
        if let Some(p) = &self.worker_bin {
            if p.is_file() {
                return Ok(p.clone());
            }
        }
        if let Ok(env) = std::env::var("HAIKU_ASR_WORKER") {
            let p = PathBuf::from(env);
            if p.is_file() {
                return Ok(p);
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                let candidates = [
                    // macOS Contents/MacOS/Haiku -> Contents/Helpers/haiku-asr-worker
                    dir.join("../Helpers/haiku-asr-worker"),
                    dir.join("haiku-asr-worker"),
                    dir.join("haiku-asr-worker.exe"),
                ];
                for c in candidates {
                    if c.is_file() {
                        return Ok(c);
                    }
                }
            }
        }
        // Development workspace fallback
        let dev_candidates = [
            PathBuf::from("native/target/release/haiku-asr-worker"),
            PathBuf::from("native/target/debug/haiku-asr-worker"),
            PathBuf::from("target/release/haiku-asr-worker"),
            PathBuf::from("target/debug/haiku-asr-worker"),
        ];
        for c in dev_candidates {
            if c.is_file() {
                return Ok(c);
            }
        }
        bail!("未找到本地语音识别组件 (haiku-asr-worker)")
    }

    fn ensure_idle_reaper(self: &Arc<Self>) {
        let mut started = self.idle_reaper_started.try_lock();
        if let Ok(ref mut flag) = started {
            if **flag {
                return;
            }
            **flag = true;
            let state = self.state.clone();
            let mut rx = self.idle_bump.subscribe();
            tokio::spawn(async move {
                loop {
                    let sleep = tokio::time::sleep(IDLE_SHUTDOWN_TTL);
                    tokio::pin!(sleep);
                    tokio::select! {
                        changed = rx.changed() => {
                            if changed.is_err() {
                                break;
                            }
                            continue;
                        }
                        _ = &mut sleep => {
                            let mut guard = match state.try_lock() {
                                Ok(g) => g,
                                Err(_) => continue, // Job currently running
                            };
                            if let Some(mut worker) = guard.take() {
                                let _ = write_request_async(&mut worker.stdin, &WorkerRequest::Shutdown).await;
                                let _ = tokio::time::timeout(Duration::from_secs(2), worker.child.wait()).await;
                                let _ = worker.child.kill().await;
                                log::info!("haiku-asr-worker idle shutdown complete");
                            }
                        }
                    }
                }
            });
        }
    }

    async fn spawn_worker(&self, model_dir: &Path) -> Result<ActiveWorker> {
        let bin = self.resolve_worker_bin()?;
        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() / 2).clamp(2, 4))
            .unwrap_or(4);
        let mut cmd = Command::new(&bin);
        cmd.arg("--model-dir")
            .arg(model_dir)
            .arg("--threads")
            .arg(threads.to_string())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .with_context(|| format!("启动 {} 失败", bin.display()))?;
        let stdin = child.stdin.take().ok_or_else(|| anyhow!("missing worker stdin"))?;
        let stdout = child.stdout.take().ok_or_else(|| anyhow!("missing worker stdout"))?;
        if let Some(stderr) = child.stderr.take() {
            tokio::spawn(async move {
                let mut reader = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    log::debug!("[haiku-asr-worker] {line}");
                }
            });
        }

        let mut stdout = BufReader::new(stdout);
        let mut line = String::new();
        let n = tokio::time::timeout(Duration::from_secs(20), stdout.read_line(&mut line))
            .await
            .context("等待语音识别组件就绪超时")??;
        if n == 0 {
            bail!("语音识别组件意外退出");
        }
        match serde_json::from_str::<WorkerEvent>(line.trim())? {
            WorkerEvent::Ready => Ok(ActiveWorker {
                child,
                stdin,
                stdout,
                model_dir: model_dir.to_path_buf(),
            }),
            WorkerEvent::Error { message, .. } => bail!("{message}"),
            other => bail!("语音识别组件握手异常: {other:?}"),
        }
    }

    pub async fn shutdown(&self) {
        let mut guard = self.state.lock().await;
        if let Some(mut worker) = guard.take() {
            let _ = write_request_async(&mut worker.stdin, &WorkerRequest::Shutdown).await;
            let _ = tokio::time::timeout(Duration::from_secs(2), worker.child.wait()).await;
            let _ = worker.child.kill().await;
        }
    }

    /// Execute one streaming transcription job. Only one job runs at a time; callers
    /// signal cancellation via `cancel_rx` (e.g. when switching tracks).
    pub async fn run_job<F>(
        self: &Arc<Self>,
        model_dir: &Path,
        config: JobConfig,
        mut chunks_rx: mpsc::Receiver<(AudioChunkHeader, Vec<f32>)>,
        mut cancel_rx: watch::Receiver<bool>,
        mut on_update: F,
    ) -> Result<bool>
    where
        F: FnMut(JobUpdate),
    {
        self.ensure_idle_reaper();
        let job_id = self.job_seq.fetch_add(1, Ordering::Relaxed);
        let mut guard = self.state.lock().await;
        self.idle_bump.send_modify(|v| *v += 1);

        // Reuse worker if alive and pointing to the same model directory.
        let need_spawn = match guard.as_mut() {
            Some(w) if w.model_dir == model_dir => match w.child.try_wait() {
                Ok(None) => false,
                _ => true,
            },
            _ => true,
        };
        if need_spawn {
            if let Some(mut old) = guard.take() {
                let _ = old.child.kill().await;
            }
            *guard = Some(self.spawn_worker(model_dir).await?);
        }

        let worker = guard.as_mut().unwrap();
        let start = StartJobRequest {
            job_id,
            model: config.model,
            language: config.language,
            separate_vocals: config.separate_vocals,
            sample_rate: config.sample_rate,
            channels: config.channels,
            vad_threshold: 0.35,
            min_silence_ms: 500,
        };
        if let Err(e) = write_request_async(&mut worker.stdin, &WorkerRequest::StartJob(start)).await
        {
            *guard = None;
            return Err(e);
        }

        let mut line_buf = String::new();
        loop {
            if *cancel_rx.borrow() {
                let _ = write_request_async(&mut worker.stdin, &WorkerRequest::CancelJob { job_id })
                    .await;
                let _ = drain_until_done(worker, job_id).await;
                self.idle_bump.send_modify(|v| *v += 1);
                return Ok(false);
            }

            let next_chunk = tokio::select! {
                _ = cancel_rx.changed() => {
                    if *cancel_rx.borrow() {
                        let _ = write_request_async(&mut worker.stdin, &WorkerRequest::CancelJob { job_id }).await;
                        let _ = drain_until_done(worker, job_id).await;
                        self.idle_bump.send_modify(|v| *v += 1);
                        return Ok(false);
                    }
                    continue;
                }
                chunk = chunks_rx.recv() => chunk,
            };

            let Some((mut header, planar_pcm)) = next_chunk else {
                break;
            };
            header.job_id = job_id;
            if let Err(e) = write_request_async(
                &mut worker.stdin,
                &WorkerRequest::AudioChunk { header, planar_pcm },
            )
            .await
            {
                *guard = None;
                return Err(e);
            }

            line_buf.clear();
            let read_res = loop {
                tokio::select! {
                    _ = cancel_rx.changed() => {
                        if *cancel_rx.borrow() {
                            // Kill worker immediately if mid-chunk cancel arrives so the next song starts fast.
                            if let Some(mut w) = guard.take() {
                                let _ = w.child.kill().await;
                            }
                            self.idle_bump.send_modify(|v| *v += 1);
                            return Ok(false);
                        }
                        // Spurious false wakeup: keep waiting for this chunk's response so protocol stays in sync.
                        continue;
                    }
                    res = tokio::time::timeout(PER_CHUNK_TIMEOUT, worker.stdout.read_line(&mut line_buf)) => {
                        break res;
                    }
                }
            };

            let n = match read_res {
                Ok(Ok(n)) => n,
                Ok(Err(e)) => {
                    *guard = None;
                    return Err(e.into());
                }
                Err(_) => {
                    if let Some(mut w) = guard.take() {
                        let _ = w.child.kill().await;
                    }
                    bail!("语音识别单个切片超时");
                }
            };
            if n == 0 {
                *guard = None;
                bail!("语音识别组件意外退出");
            }
            let event = match serde_json::from_str::<WorkerEvent>(line_buf.trim()) {
                Ok(ev) => ev,
                Err(e) => {
                    *guard = None;
                    return Err(e.into());
                }
            };
            match event {
                WorkerEvent::Partial {
                    job_id: ev_id,
                    covered_secs,
                    lines,
                } if ev_id == job_id => {
                    on_update(JobUpdate::Partial {
                        covered_secs,
                        lines,
                    });
                }
                WorkerEvent::Error { message, .. } => {
                    *guard = None;
                    bail!("{message}");
                }
                _ => {}
            }
        }

        // All chunks sent; finalize tail VAD segment.
        if let Err(e) =
            write_request_async(&mut worker.stdin, &WorkerRequest::FinishJob { job_id }).await
        {
            *guard = None;
            return Err(e);
        }

        line_buf.clear();
        let n = tokio::time::timeout(PER_CHUNK_TIMEOUT, worker.stdout.read_line(&mut line_buf))
            .await
            .context("等待语音识别收尾超时")??;
        if n == 0 {
            *guard = None;
            bail!("语音识别组件意外退出");
        }
        self.idle_bump.send_modify(|v| *v += 1);

        match serde_json::from_str::<WorkerEvent>(line_buf.trim())? {
            WorkerEvent::Done {
                job_id: ev_id,
                covered_secs,
                lines,
            } if ev_id == job_id => {
                on_update(JobUpdate::Done {
                    covered_secs,
                    lines,
                });
                Ok(true)
            }
            WorkerEvent::Error { message, .. } => bail!("{message}"),
            other => bail!("语音识别结束响应异常: {other:?}"),
        }
    }
}

async fn drain_until_done(worker: &mut ActiveWorker, job_id: u64) -> Result<()> {
    let mut line = String::new();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(3);
    while tokio::time::Instant::now() < deadline {
        line.clear();
        let n = tokio::time::timeout(Duration::from_secs(1), worker.stdout.read_line(&mut line))
            .await??;
        if n == 0 {
            break;
        }
        if let Ok(WorkerEvent::Done { job_id: id, .. }) = serde_json::from_str(line.trim()) {
            if id == job_id {
                break;
            }
        }
    }
    Ok(())
}
