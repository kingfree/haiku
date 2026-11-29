//! Standalone local ASR worker process (`haiku-asr-worker`).
//!
//! Reads binary-framed PCM chunks from stdin and emits incremental JSONL karaoke lyric events
//! to stdout. Supports both `sensevoice` (SenseVoice Small INT8) and `qwen3` (Qwen3-ASR 0.6B INT8),
//! isolating ONNX Runtime memory and C++ FFI from the main Haiku playback process.

mod source_separation;

use anyhow::{Context, Result, anyhow, bail};
use haiku_asr::{
    models::{MODEL_QWEN3, ModelPaths, normalize_model_id},
    postprocess::{align_text_with_anchors, align_text_with_energy, build_lines_from_tokens},
    protocol::{
        StartJobRequest, WorkerEvent, WorkerRequest, read_request_sync, write_event_sync,
    },
};
use haiku_lyrics::LyricLine;
use sherpa_onnx::{
    LinearResampler, OfflineQwen3ASRModelConfig, OfflineRecognizer, OfflineRecognizerConfig,
    OfflineSenseVoiceModelConfig, SileroVadModelConfig, VadModelConfig, VoiceActivityDetector,
};
use source_separation::SpleeterSeparator;
use std::{
    env,
    io::{self, BufReader, BufWriter},
    path::PathBuf,
};

const VAD_SAMPLE_RATE: i32 = 16_000;
const VAD_WINDOW_SIZE: usize = 512;

struct WorkerState {
    paths: ModelPaths,
    threads: i32,
    separator: Option<SpleeterSeparator>,
    sensevoice: Option<(String, OfflineRecognizer)>,
    qwen3: Option<OfflineRecognizer>,
    active: Option<ActiveJob>,
}

struct ActiveJob {
    job_id: u64,
    model: String,
    separate_vocals: bool,
    vad: VoiceActivityDetector,
    resampler: Option<(i32, LinearResampler)>,
    vad_tail: Vec<f32>,
    covered_secs: f64,
}

impl WorkerState {
    fn new(paths: ModelPaths, threads: i32) -> Self {
        Self {
            paths,
            threads,
            separator: None,
            sensevoice: None,
            qwen3: None,
            active: None,
        }
    }

    fn ensure_sensevoice(&mut self, language: &str) -> Result<()> {
        let lang = normalize_lang(language);
        let needs_load = match &self.sensevoice {
            Some((cur, _)) => cur != lang,
            None => true,
        };
        if needs_load {
            if !self.paths.is_sensevoice_complete() {
                bail!("SenseVoice 模型文件不完整");
            }
            let mut cfg = OfflineRecognizerConfig::default();
            cfg.model_config.sense_voice = OfflineSenseVoiceModelConfig {
                model: Some(self.paths.sensevoice_model.to_string_lossy().into_owned()),
                language: Some(lang.to_string()),
                use_itn: true,
            };
            cfg.model_config.tokens =
                Some(self.paths.sensevoice_tokens.to_string_lossy().into_owned());
            cfg.model_config.num_threads = self.threads;
            cfg.model_config.provider = Some("cpu".into());
            let rec = OfflineRecognizer::create(&cfg)
                .ok_or_else(|| anyhow!("初始化 SenseVoice 识别引擎失败"))?;
            self.sensevoice = Some((lang.to_string(), rec));
        }
        Ok(())
    }

    fn ensure_qwen3(&mut self) -> Result<()> {
        if self.qwen3.is_none() {
            if !self.paths.is_qwen3_complete() {
                bail!("Qwen3-ASR 0.6B 模型文件不完整");
            }
            let mut cfg = OfflineRecognizerConfig::default();
            cfg.model_config.qwen3_asr = OfflineQwen3ASRModelConfig {
                conv_frontend: Some(
                    self.paths
                        .qwen3_conv_frontend
                        .to_string_lossy()
                        .into_owned(),
                ),
                encoder: Some(self.paths.qwen3_encoder.to_string_lossy().into_owned()),
                decoder: Some(self.paths.qwen3_decoder.to_string_lossy().into_owned()),
                tokenizer: Some(self.paths.qwen3_tokenizer.to_string_lossy().into_owned()),
                ..Default::default()
            };
            cfg.model_config.tokens = Some(String::new());
            cfg.model_config.num_threads = self.threads;
            cfg.model_config.provider = Some("cpu".into());
            let rec = OfflineRecognizer::create(&cfg)
                .ok_or_else(|| anyhow!("初始化 Qwen3-ASR 0.6B 识别引擎失败"))?;
            self.qwen3 = Some(rec);
        }
        Ok(())
    }

    fn ensure_separator(&mut self) -> Result<&SpleeterSeparator> {
        if self.separator.is_none() {
            let sep = SpleeterSeparator::create(
                &self.paths.spleeter_vocals,
                &self.paths.spleeter_accompaniment,
                self.threads,
            )?;
            self.separator = Some(sep);
        }
        Ok(self.separator.as_ref().unwrap())
    }

    fn start_job(&mut self, req: StartJobRequest) -> Result<()> {
        let model = normalize_model_id(&req.model).to_string();
        if model == MODEL_QWEN3 {
            self.ensure_qwen3()?;
            // If SenseVoice is also installed on disk, load it as a fast CTC acoustic anchor
            // aligner so Qwen3-ASR gets frame-accurate word timestamps at ~0.008x RTF overhead.
            if self.paths.is_sensevoice_complete() {
                let _ = self.ensure_sensevoice(&req.language);
            }
        } else {
            // Release Qwen3 RAM immediately if switching back to the lightweight model.
            self.qwen3 = None;
            self.ensure_sensevoice(&req.language)?;
        }
        if req.separate_vocals {
            self.ensure_separator()?;
        }

        let vad_cfg = VadModelConfig {
            silero_vad: SileroVadModelConfig {
                model: Some(self.paths.vad_model.to_string_lossy().into_owned()),
                threshold: req.vad_threshold,
                min_silence_duration: (req.min_silence_ms as f32) / 1000.0,
                min_speech_duration: 0.25,
                window_size: VAD_WINDOW_SIZE as i32,
                max_speech_duration: 12.0,
            },
            sample_rate: VAD_SAMPLE_RATE,
            num_threads: 1,
            provider: Some("cpu".into()),
            ..Default::default()
        };
        let vad = VoiceActivityDetector::create(&vad_cfg, 60.0)
            .ok_or_else(|| anyhow!("初始化 Silero VAD 失败"))?;

        self.active = Some(ActiveJob {
            job_id: req.job_id,
            model,
            separate_vocals: req.separate_vocals,
            vad,
            resampler: None,
            vad_tail: Vec::with_capacity(VAD_WINDOW_SIZE),
            covered_secs: 0.0,
        });
        Ok(())
    }

    fn process_chunk(
        &mut self,
        job_id: u64,
        base_sec: f64,
        pad_left_sec: f32,
        pad_right_sec: f32,
        channels: u16,
        sample_rate: u32,
        planar_pcm: &[f32],
    ) -> Result<(f64, Vec<LyricLine>)> {
        let separate = match self.active.as_ref() {
            Some(job) if job.job_id == job_id => job.separate_vocals,
            _ => return Ok((0.0, Vec::new())),
        };

        let (mono, mono_sr) = if separate {
            let sep = self.ensure_separator()?;
            let (out_sr, mono_vocals) =
                sep.extract_mono_vocals(planar_pcm, channels as usize, sample_rate as i32)?;
            (mono_vocals, out_sr)
        } else {
            (
                mix_planar_to_mono(planar_pcm, channels as usize),
                sample_rate as i32,
            )
        };

        // Crop overlap padding on both sides so STFT boundary artifacts never enter VAD.
        let pad_left_samples = ((pad_left_sec.max(0.0) as f64) * mono_sr as f64).round() as usize;
        let pad_right_samples = ((pad_right_sec.max(0.0) as f64) * mono_sr as f64).round() as usize;
        let start = pad_left_samples.min(mono.len());
        let end = mono.len().saturating_sub(pad_right_samples).max(start);
        let kept = &mono[start..end];
        let kept_secs = (kept.len() as f64) / (mono_sr.max(1) as f64);

        let sv_ref = self.sensevoice.as_ref().map(|(_, r)| r);
        let qwen_ref = self.qwen3.as_ref();
        let job = self.active.as_mut().unwrap();

        let mono_16k = resample_if_needed(&mut job.resampler, mono_sr, kept, false)?;
        let lines = feed_vad_and_decode(
            &job.vad,
            &mut job.vad_tail,
            &job.model,
            sv_ref,
            qwen_ref,
            &mono_16k,
            false,
        );
        job.covered_secs = (base_sec + kept_secs).max(job.covered_secs);
        Ok((job.covered_secs, lines))
    }

    fn finish_job(&mut self, job_id: u64) -> Result<(f64, Vec<LyricLine>)> {
        let Some(mut job) = self.active.take() else {
            return Ok((0.0, Vec::new()));
        };
        if job.job_id != job_id {
            return Ok((0.0, Vec::new()));
        }
        let sv_ref = self.sensevoice.as_ref().map(|(_, r)| r);
        let qwen_ref = self.qwen3.as_ref();

        let tail_16k = if let Some((_, resampler)) = job.resampler.as_ref() {
            resampler.resample(&[], true)
        } else {
            Vec::new()
        };
        let lines = feed_vad_and_decode(
            &job.vad,
            &mut job.vad_tail,
            &job.model,
            sv_ref,
            qwen_ref,
            &tail_16k,
            true,
        );
        Ok((job.covered_secs, lines))
    }

    fn cancel_job(&mut self, job_id: u64) -> f64 {
        if self.active.as_ref().is_some_and(|j| j.job_id == job_id) {
            let job = self.active.take().unwrap();
            job.covered_secs
        } else {
            0.0
        }
    }
}

fn normalize_lang(lang: &str) -> &str {
    match lang.trim() {
        "zh" | "en" | "ja" | "ko" | "yue" | "auto" => lang.trim(),
        _ => "auto",
    }
}

fn mix_planar_to_mono(planar: &[f32], channels: usize) -> Vec<f32> {
    if channels == 0 || planar.is_empty() {
        return Vec::new();
    }
    if channels == 1 {
        return planar.to_vec();
    }
    let frames = planar.len() / channels;
    let mut mono = vec![0.0_f32; frames];
    let scale = 1.0 / (channels as f32);
    for c in 0..channels {
        let slice = &planar[c * frames..(c + 1) * frames];
        for (dst, &src) in mono.iter_mut().zip(slice.iter()) {
            *dst += src * scale;
        }
    }
    mono
}

fn resample_if_needed(
    slot: &mut Option<(i32, LinearResampler)>,
    in_sr: i32,
    samples: &[f32],
    flush: bool,
) -> Result<Vec<f32>> {
    if in_sr == VAD_SAMPLE_RATE {
        return Ok(samples.to_vec());
    }
    let rebuild = match slot {
        Some((sr, _)) => *sr != in_sr,
        None => true,
    };
    if rebuild {
        let r = LinearResampler::create(in_sr, VAD_SAMPLE_RATE)
            .ok_or_else(|| anyhow!("创建重采样器失败 ({in_sr} -> {VAD_SAMPLE_RATE})"))?;
        *slot = Some((in_sr, r));
    }
    Ok(slot.as_ref().unwrap().1.resample(samples, flush))
}

fn feed_vad_and_decode(
    vad: &VoiceActivityDetector,
    tail: &mut Vec<f32>,
    model: &str,
    sensevoice: Option<&OfflineRecognizer>,
    qwen3: Option<&OfflineRecognizer>,
    samples_16k: &[f32],
    flush: bool,
) -> Vec<LyricLine> {
    let mut combined = Vec::with_capacity(tail.len() + samples_16k.len());
    combined.extend_from_slice(tail);
    combined.extend_from_slice(samples_16k);
    tail.clear();

    let mut pos = 0usize;
    let mut lines = Vec::new();
    while pos + VAD_WINDOW_SIZE <= combined.len() {
        vad.accept_waveform(&combined[pos..pos + VAD_WINDOW_SIZE]);
        drain_vad_segments(vad, model, sensevoice, qwen3, &mut lines);
        pos += VAD_WINDOW_SIZE;
    }

    if pos < combined.len() {
        if flush {
            let mut padded = vec![0.0_f32; VAD_WINDOW_SIZE];
            let rem = combined.len() - pos;
            padded[..rem].copy_from_slice(&combined[pos..]);
            vad.accept_waveform(&padded);
        } else {
            tail.extend_from_slice(&combined[pos..]);
        }
    }

    if flush {
        vad.flush();
        drain_vad_segments(vad, model, sensevoice, qwen3, &mut lines);
    }
    lines
}

fn drain_vad_segments(
    vad: &VoiceActivityDetector,
    model: &str,
    sensevoice: Option<&OfflineRecognizer>,
    qwen3: Option<&OfflineRecognizer>,
    out: &mut Vec<LyricLine>,
) {
    while let Some(seg) = vad.front() {
        let seg_start = (seg.start() as f64) / (VAD_SAMPLE_RATE as f64);
        let samples = seg.samples();
        if !samples.is_empty() {
            if model == MODEL_QWEN3 {
                if let Some(qwen) = qwen3 {
                    let stream = qwen.create_stream();
                    stream.accept_waveform(VAD_SAMPLE_RATE, samples);
                    qwen.decode(&stream);
                    if let Some(res) = stream.get_result() {
                        let text = res.text.trim();
                        if !text.is_empty() {
                            if let Some(ts) = res.timestamps.filter(|t| !t.is_empty()) {
                                out.extend(build_lines_from_tokens(
                                    seg_start,
                                    &res.tokens,
                                    &ts,
                                    samples,
                                ));
                            } else if let Some(sv) = sensevoice {
                                let sv_stream = sv.create_stream();
                                sv_stream.accept_waveform(VAD_SAMPLE_RATE, samples);
                                sv.decode(&sv_stream);
                                if let Some(sv_res) = sv_stream.get_result() {
                                    if let Some(sv_ts) = sv_res.timestamps {
                                        out.extend(align_text_with_anchors(
                                            seg_start,
                                            text,
                                            &sv_res.tokens,
                                            &sv_ts,
                                            samples,
                                        ));
                                    } else {
                                        out.extend(align_text_with_energy(seg_start, text, samples));
                                    }
                                } else {
                                    out.extend(align_text_with_energy(seg_start, text, samples));
                                }
                            } else {
                                out.extend(align_text_with_energy(seg_start, text, samples));
                            }
                        }
                    }
                }
            } else if let Some(sv) = sensevoice {
                let stream = sv.create_stream();
                stream.accept_waveform(VAD_SAMPLE_RATE, samples);
                sv.decode(&stream);
                if let Some(res) = stream.get_result() {
                    if let Some(timestamps) = res.timestamps {
                        if !res.tokens.is_empty() {
                            out.extend(build_lines_from_tokens(
                                seg_start,
                                &res.tokens,
                                &timestamps,
                                samples,
                            ));
                        }
                    }
                }
            }
        }
        drop(seg);
        vad.pop();
    }
}

#[cfg(unix)]
fn lower_process_priority() {
    unsafe extern "C" {
        fn setpriority(which: i32, who: u32, prio: i32) -> i32;
    }
    unsafe {
        let _ = setpriority(0, 0, 10);
    }
}

#[cfg(not(unix))]
fn lower_process_priority() {}

fn parse_args() -> Result<(PathBuf, i32)> {
    let mut args = env::args().skip(1);
    let mut model_dir: Option<PathBuf> = None;
    let mut threads: i32 = 4;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--model-dir" => {
                let val = args.next().ok_or_else(|| anyhow!("missing --model-dir value"))?;
                model_dir = Some(PathBuf::from(val));
            }
            "--threads" => {
                let val = args.next().ok_or_else(|| anyhow!("missing --threads value"))?;
                threads = val.parse::<i32>().context("invalid --threads")?.clamp(1, 8);
            }
            other => bail!("unknown argument: {other}"),
        }
    }
    let dir = model_dir.ok_or_else(|| anyhow!("--model-dir is required"))?;
    Ok((dir, threads))
}

fn main() {
    lower_process_priority();
    let stdout = io::stdout();
    let mut out = BufWriter::new(stdout.lock());

    let (model_dir, threads) = match parse_args() {
        Ok(v) => v,
        Err(e) => {
            let _ = write_event_sync(
                &mut out,
                &WorkerEvent::Error {
                    job_id: 0,
                    message: e.to_string(),
                },
            );
            std::process::exit(2);
        }
    };

    let paths = ModelPaths::in_dir(model_dir);
    if !paths.any_model_complete() {
        let _ = write_event_sync(
            &mut out,
            &WorkerEvent::Error {
                job_id: 0,
                message: "本地识别模型文件不完整".into(),
            },
        );
        std::process::exit(2);
    }

    let mut state = WorkerState::new(paths, threads);
    if write_event_sync(&mut out, &WorkerEvent::Ready).is_err() {
        return;
    }

    let stdin = io::stdin();
    let mut reader = BufReader::new(stdin.lock());

    loop {
        let req = match read_request_sync(&mut reader) {
            Ok(Some(r)) => r,
            Ok(None) => break,
            Err(e) => {
                eprintln!("read_request_sync error: {e}");
                break;
            }
        };

        match req {
            WorkerRequest::StartJob(start) => {
                let job_id = start.job_id;
                if let Err(e) = state.start_job(start) {
                    let _ = write_event_sync(
                        &mut out,
                        &WorkerEvent::Error {
                            job_id,
                            message: e.to_string(),
                        },
                    );
                }
            }
            WorkerRequest::AudioChunk { header, planar_pcm } => {
                let job_id = header.job_id;
                match state.process_chunk(
                    job_id,
                    header.base_sec,
                    header.pad_left_sec,
                    header.pad_right_sec,
                    header.channels,
                    header.sample_rate,
                    &planar_pcm,
                ) {
                    Ok((covered_secs, lines)) => {
                        if write_event_sync(
                            &mut out,
                            &WorkerEvent::Partial {
                                job_id,
                                covered_secs,
                                lines,
                            },
                        )
                        .is_err()
                        {
                            break;
                        }
                    }
                    Err(e) => {
                        let _ = write_event_sync(
                            &mut out,
                            &WorkerEvent::Error {
                                job_id,
                                message: e.to_string(),
                            },
                        );
                    }
                }
            }
            WorkerRequest::FinishJob { job_id } => match state.finish_job(job_id) {
                Ok((covered_secs, lines)) => {
                    if write_event_sync(
                        &mut out,
                        &WorkerEvent::Done {
                            job_id,
                            covered_secs,
                            lines,
                        },
                    )
                    .is_err()
                    {
                        break;
                    }
                }
                Err(e) => {
                    let _ = write_event_sync(
                        &mut out,
                        &WorkerEvent::Error {
                            job_id,
                            message: e.to_string(),
                        },
                    );
                }
            },
            WorkerRequest::CancelJob { job_id } => {
                let covered_secs = state.cancel_job(job_id);
                let _ = write_event_sync(
                    &mut out,
                    &WorkerEvent::Done {
                        job_id,
                        covered_secs,
                        lines: Vec::new(),
                    },
                );
            }
            WorkerRequest::Shutdown => break,
        }
    }
}
