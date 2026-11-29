//! Streaming `symphonia` decoder that reads from [`haiku_audio::player::AudioSourceHandle`]
//! and emits overlapping planar f32 PCM chunks for `haiku-asr-worker`.

use crate::protocol::AudioChunkHeader;
use anyhow::{Context, Result, anyhow};
use haiku_audio::player::AudioSourceHandle;
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use symphonia::core::{
    audio::SampleBuffer,
    codecs::{CODEC_TYPE_NULL, DecoderOptions},
    errors::Error as SymphoniaError,
    formats::FormatOptions,
    io::MediaSourceStream,
    meta::MetadataOptions,
    probe::Hint,
};
use tokio::sync::mpsc;

pub const CHUNK_STRIDE_SECS: f64 = 30.0;
pub const CHUNK_OVERLAP_SECS: f64 = 2.0;
pub const SEP_TARGET_RATE: u32 = 44_100;
pub const DIRECT_TARGET_RATE: u32 = 16_000;

/// Decode `source` on a blocking thread and stream planar f32 PCM chunks with overlap padding
/// into `tx`. Returns cleanly on EOF or cancellation (`cancel` flag / closed `tx`).
pub fn stream_audio_chunks(
    source: AudioSourceHandle,
    separate_vocals: bool,
    cancel: Arc<AtomicBool>,
    tx: mpsc::Sender<(AudioChunkHeader, Vec<f32>)>,
) -> Result<()> {
    let media_source = source
        .open_media_source(cancel.clone())
        .context("打开音频源失败")?;
    let mut hint = Hint::new();
    if let AudioSourceHandle::LocalFile { ref path, .. } = source {
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(ext);
        }
    }

    let mss = MediaSourceStream::new(media_source, Default::default());
    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .context("无法识别音频封装格式")?;
    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| anyhow!("音频流中未找到可解码音轨"))?;
    let track_id = track.id;
    let src_sr = track.codec_params.sample_rate.unwrap_or(44_100);
    let src_ch = track
        .codec_params
        .channels
        .map(|c| c.count())
        .unwrap_or(2)
        .max(1);
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .context("创建音频解码器失败")?;

    let target_sr = if separate_vocals {
        SEP_TARGET_RATE
    } else {
        DIRECT_TARGET_RATE
    };
    let target_ch: usize = if separate_vocals { 2 } else { 1 };
    let stride_frames = (CHUNK_STRIDE_SECS * target_sr as f64).round() as usize;
    let overlap_frames = (CHUNK_OVERLAP_SECS * target_sr as f64).round() as usize;

    // Planar ring buffer per channel storing frames starting at `buf_start_frame`.
    let mut channels_buf: Vec<Vec<f32>> = vec![Vec::with_capacity(stride_frames + overlap_frames * 2); target_ch];
    let mut emitted_kept_frames: usize = 0; // total kept frames emitted so far
    let mut buf_start_frame: usize = 0; // global frame index of channels_buf[c][0]
    let mut seq: u32 = 0;
    let mut sample_buf: Option<SampleBuffer<f32>> = None;
    let mut resampler = StreamingLinearResampler::new(src_sr, target_sr, target_ch);

    loop {
        if cancel.load(Ordering::Acquire) || tx.is_closed() {
            return Ok(());
        }
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymphoniaError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => {
                break;
            }
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(e) => {
                if cancel.load(Ordering::Acquire) {
                    return Ok(());
                }
                // Treat truncated EOF at end of stream cleanly if we already decoded audio.
                if emitted_kept_frames > 0 || !channels_buf[0].is_empty() {
                    break;
                }
                return Err(anyhow!("读取音频包失败: {e}"));
            }
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(_) if cancel.load(Ordering::Acquire) => return Ok(()),
            Err(e) => return Err(anyhow!("解码音频包失败: {e}")),
        };
        let spec = *decoded.spec();
        let frames = decoded.frames();
        if frames == 0 {
            continue;
        }
        let buf = sample_buf.get_or_insert_with(|| SampleBuffer::<f32>::new(decoded.capacity() as u64, spec));
        if buf.capacity() < decoded.capacity() {
            *buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        }
        buf.copy_interleaved_ref(decoded);
        let interleaved = buf.samples();
        let pkt_ch = spec.channels.count().max(1);
        let pkt_sr = spec.rate.max(1);
        if pkt_sr != resampler.in_sr {
            resampler = StreamingLinearResampler::new(pkt_sr, target_sr, target_ch);
        }

        // Convert interleaved source channels into planar target channels, then resample if needed.
        let mut src_planar = vec![Vec::with_capacity(frames); target_ch];
        if target_ch == 1 {
            let scale = 1.0 / (pkt_ch as f32);
            for frame in interleaved.chunks_exact(pkt_ch) {
                let sum: f32 = frame.iter().copied().sum();
                src_planar[0].push(sum * scale);
            }
        } else if pkt_ch == 1 {
            for &s in interleaved {
                src_planar[0].push(s);
                src_planar[1].push(s);
            }
        } else {
            for frame in interleaved.chunks_exact(pkt_ch) {
                src_planar[0].push(frame[0]);
                src_planar[1].push(frame[1]);
            }
        }
        let _ = src_ch;

        resampler.push_and_drain(&src_planar, &mut channels_buf);

        // Emit complete chunk whenever we have `[emitted_kept_frames .. emitted_kept_frames + stride + overlap]`.
        loop {
            let total_avail = buf_start_frame + channels_buf[0].len();
            let need_end = emitted_kept_frames + stride_frames + overlap_frames;
            if total_avail < need_end {
                break;
            }
            let win_start = emitted_kept_frames.saturating_sub(overlap_frames);
            let pad_left_frames = emitted_kept_frames - win_start;
            let rel_start = win_start - buf_start_frame;
            let rel_end = need_end - buf_start_frame;

            let mut planar_pcm = Vec::with_capacity((rel_end - rel_start) * target_ch);
            for ch in &channels_buf {
                planar_pcm.extend_from_slice(&ch[rel_start..rel_end]);
            }
            let header = AudioChunkHeader {
                job_id: 0,
                seq,
                base_sec: emitted_kept_frames as f64 / target_sr as f64,
                pad_left_sec: pad_left_frames as f32 / target_sr as f32,
                pad_right_sec: overlap_frames as f32 / target_sr as f32,
                channels: target_ch as u16,
                sample_rate: target_sr,
            };
            if tx.blocking_send((header, planar_pcm)).is_err() {
                return Ok(());
            }
            seq += 1;
            emitted_kept_frames += stride_frames;

            // Drop frames older than `emitted_kept_frames - overlap_frames`.
            let keep_from = emitted_kept_frames.saturating_sub(overlap_frames);
            if keep_from > buf_start_frame {
                let drop_n = (keep_from - buf_start_frame).min(channels_buf[0].len());
                for ch in &mut channels_buf {
                    ch.drain(..drop_n);
                }
                buf_start_frame += drop_n;
            }
        }
    }

    if cancel.load(Ordering::Acquire) || tx.is_closed() {
        return Ok(());
    }

    // Emit remaining tail frames (no right overlap needed at EOF).
    let total_avail = buf_start_frame + channels_buf[0].len();
    if total_avail > emitted_kept_frames {
        let win_start = emitted_kept_frames.saturating_sub(overlap_frames);
        let pad_left_frames = emitted_kept_frames - win_start;
        let rel_start = win_start.saturating_sub(buf_start_frame);
        let rel_end = channels_buf[0].len();
        if rel_end > rel_start {
            let mut planar_pcm = Vec::with_capacity((rel_end - rel_start) * target_ch);
            for ch in &channels_buf {
                planar_pcm.extend_from_slice(&ch[rel_start..rel_end]);
            }
            let header = AudioChunkHeader {
                job_id: 0,
                seq,
                base_sec: emitted_kept_frames as f64 / target_sr as f64,
                pad_left_sec: pad_left_frames as f32 / target_sr as f32,
                pad_right_sec: 0.0,
                channels: target_ch as u16,
                sample_rate: target_sr,
            };
            let _ = tx.blocking_send((header, planar_pcm));
        }
    }

    Ok(())
}

/// Lightweight streaming linear resampler across packet boundaries; zero-cost passthrough when `in_sr == out_sr`.
struct StreamingLinearResampler {
    in_sr: u32,
    out_sr: u32,
    step: f64,
    phase: f64,
    prev: Vec<f32>,
    has_prev: bool,
}

impl StreamingLinearResampler {
    fn new(in_sr: u32, out_sr: u32, channels: usize) -> Self {
        Self {
            in_sr,
            out_sr,
            step: in_sr as f64 / out_sr.max(1) as f64,
            phase: 0.0,
            prev: vec![0.0; channels],
            has_prev: false,
        }
    }

    fn push_and_drain(&mut self, input: &[Vec<f32>], output: &mut [Vec<f32>]) {
        if input.is_empty() || input[0].is_empty() {
            return;
        }
        if self.in_sr == self.out_sr {
            for (dst, src) in output.iter_mut().zip(input.iter()) {
                dst.extend_from_slice(src);
            }
            return;
        }

        let in_len = input[0].len();
        let ch_count = input.len();
        let mut pos = self.phase;

        // If `pos < 0.0` we interpolate between `prev` (-1.0) and `input[0]` (0.0).
        while pos < (in_len - 1) as f64 {
            if pos < 0.0 && self.has_prev {
                let frac = (pos + 1.0) as f32;
                for c in 0..ch_count {
                    let v = self.prev[c] * (1.0 - frac) + input[c][0] * frac;
                    output[c].push(v);
                }
            } else {
                let idx = pos.max(0.0) as usize;
                let frac = (pos - idx as f64) as f32;
                let next = (idx + 1).min(in_len - 1);
                for c in 0..ch_count {
                    let v = input[c][idx] * (1.0 - frac) + input[c][next] * frac;
                    output[c].push(v);
                }
            }
            pos += self.step;
        }

        for c in 0..ch_count {
            self.prev[c] = input[c][in_len - 1];
        }
        self.has_prev = true;
        self.phase = pos - in_len as f64;
    }
}
