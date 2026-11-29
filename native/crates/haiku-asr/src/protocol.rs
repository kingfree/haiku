//! Binary-framed stdin / JSONL stdout protocol between Haiku and `haiku-asr-worker`.

use anyhow::{Context, Result, bail};
use haiku_lyrics::LyricLine;
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use tokio::io::{AsyncWrite, AsyncWriteExt};

pub const TAG_START_JOB: u8 = 0x01;
pub const TAG_AUDIO_CHUNK: u8 = 0x02;
pub const TAG_FINISH_JOB: u8 = 0x03;
pub const TAG_CANCEL_JOB: u8 = 0x04;
pub const TAG_SHUTDOWN: u8 = 0x05;

/// Fixed byte length of the `AudioChunkHeader` binary prefix before planar f32 PCM data.
const AUDIO_CHUNK_HEADER_LEN: usize = 8 + 4 + 8 + 4 + 4 + 2 + 4; // 34 bytes
/// Safety cap on incoming frame payloads (64 MiB — well above a 34s 44.1kHz stereo f32 chunk ~12 MiB).
const MAX_FRAME_BYTES: usize = 64 * 1024 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartJobRequest {
    pub job_id: u64,
    /// `"sensevoice"` | `"qwen3"`
    #[serde(default = "default_model")]
    pub model: String,
    /// `"auto"` | `"zh"` | `"en"` | `"ja"` | `"ko"` | `"yue"`
    pub language: String,
    pub separate_vocals: bool,
    pub sample_rate: u32,
    pub channels: u16,
    #[serde(default = "default_vad_threshold")]
    pub vad_threshold: f32,
    #[serde(default = "default_min_silence_ms")]
    pub min_silence_ms: u32,
}

fn default_model() -> String {
    crate::models::MODEL_SENSEVOICE.into()
}

fn default_vad_threshold() -> f32 {
    0.35
}

fn default_min_silence_ms() -> u32 {
    500
}

#[derive(Clone, Debug, PartialEq)]
pub struct AudioChunkHeader {
    pub job_id: u64,
    pub seq: u32,
    /// Timeline position (seconds) of the *kept* center region start (after `pad_left_sec`).
    pub base_sec: f64,
    /// Left overlap duration (seconds) included before `base_sec` for separation edge context.
    pub pad_left_sec: f32,
    /// Right overlap duration (seconds) included after the kept region end.
    pub pad_right_sec: f32,
    pub channels: u16,
    pub sample_rate: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobIdRequest {
    pub job_id: u64,
}

#[derive(Clone, Debug)]
pub enum WorkerRequest {
    StartJob(StartJobRequest),
    /// Planar f32 PCM: `[ch0_sample0..ch0_sampleN, ch1_sample0..ch1_sampleN]`.
    AudioChunk {
        header: AudioChunkHeader,
        planar_pcm: Vec<f32>,
    },
    FinishJob {
        job_id: u64,
    },
    CancelJob {
        job_id: u64,
    },
    Shutdown,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum WorkerEvent {
    Ready,
    Partial {
        #[serde(rename = "jobId")]
        job_id: u64,
        #[serde(rename = "coveredSecs")]
        covered_secs: f64,
        lines: Vec<LyricLine>,
    },
    Done {
        #[serde(rename = "jobId")]
        job_id: u64,
        #[serde(rename = "coveredSecs")]
        covered_secs: f64,
        lines: Vec<LyricLine>,
    },
    Error {
        #[serde(rename = "jobId")]
        job_id: u64,
        message: String,
    },
}

fn encode_chunk_header(h: &AudioChunkHeader) -> [u8; AUDIO_CHUNK_HEADER_LEN] {
    let mut buf = [0u8; AUDIO_CHUNK_HEADER_LEN];
    buf[0..8].copy_from_slice(&h.job_id.to_le_bytes());
    buf[8..12].copy_from_slice(&h.seq.to_le_bytes());
    buf[12..20].copy_from_slice(&h.base_sec.to_le_bytes());
    buf[20..24].copy_from_slice(&h.pad_left_sec.to_le_bytes());
    buf[24..28].copy_from_slice(&h.pad_right_sec.to_le_bytes());
    buf[28..30].copy_from_slice(&h.channels.to_le_bytes());
    buf[30..34].copy_from_slice(&h.sample_rate.to_le_bytes());
    buf
}

fn decode_chunk_header(buf: &[u8]) -> Result<AudioChunkHeader> {
    if buf.len() < AUDIO_CHUNK_HEADER_LEN {
        bail!("audio chunk header truncated: {} bytes", buf.len());
    }
    Ok(AudioChunkHeader {
        job_id: u64::from_le_bytes(buf[0..8].try_into().unwrap()),
        seq: u32::from_le_bytes(buf[8..12].try_into().unwrap()),
        base_sec: f64::from_le_bytes(buf[12..20].try_into().unwrap()),
        pad_left_sec: f32::from_le_bytes(buf[20..24].try_into().unwrap()),
        pad_right_sec: f32::from_le_bytes(buf[24..28].try_into().unwrap()),
        channels: u16::from_le_bytes(buf[28..30].try_into().unwrap()),
        sample_rate: u32::from_le_bytes(buf[30..34].try_into().unwrap()),
    })
}

pub async fn write_request_async<W: AsyncWrite + Unpin>(
    writer: &mut W,
    req: &WorkerRequest,
) -> Result<()> {
    match req {
        WorkerRequest::StartJob(start) => {
            let body = serde_json::to_vec(start)?;
            write_frame_async(writer, TAG_START_JOB, &body).await
        }
        WorkerRequest::AudioChunk { header, planar_pcm } => {
            let pcm_bytes = planar_pcm.len() * 4;
            let total = AUDIO_CHUNK_HEADER_LEN + pcm_bytes;
            if total > MAX_FRAME_BYTES {
                bail!("audio chunk too large: {total} bytes");
            }
            let mut prefix = [0u8; 5 + AUDIO_CHUNK_HEADER_LEN];
            prefix[0] = TAG_AUDIO_CHUNK;
            prefix[1..5].copy_from_slice(&(total as u32).to_le_bytes());
            prefix[5..].copy_from_slice(&encode_chunk_header(header));
            writer.write_all(&prefix).await?;

            // Stream PCM bytes in 64 KiB slices to avoid doubling large audio buffers.
            let mut scratch = [0u8; 64 * 1024];
            let mut offset = 0usize;
            while offset < planar_pcm.len() {
                let count = (planar_pcm.len() - offset).min(scratch.len() / 4);
                for (i, &sample) in planar_pcm[offset..offset + count].iter().enumerate() {
                    scratch[i * 4..i * 4 + 4].copy_from_slice(&sample.to_le_bytes());
                }
                writer.write_all(&scratch[..count * 4]).await?;
                offset += count;
            }
            writer.flush().await?;
            Ok(())
        }
        WorkerRequest::FinishJob { job_id } => {
            let body = serde_json::to_vec(&JobIdRequest { job_id: *job_id })?;
            write_frame_async(writer, TAG_FINISH_JOB, &body).await
        }
        WorkerRequest::CancelJob { job_id } => {
            let body = serde_json::to_vec(&JobIdRequest { job_id: *job_id })?;
            write_frame_async(writer, TAG_CANCEL_JOB, &body).await
        }
        WorkerRequest::Shutdown => write_frame_async(writer, TAG_SHUTDOWN, &[]).await,
    }
}

async fn write_frame_async<W: AsyncWrite + Unpin>(
    writer: &mut W,
    tag: u8,
    payload: &[u8],
) -> Result<()> {
    let mut header = [0u8; 5];
    header[0] = tag;
    header[1..5].copy_from_slice(&(payload.len() as u32).to_le_bytes());
    writer.write_all(&header).await?;
    if !payload.is_empty() {
        writer.write_all(payload).await?;
    }
    writer.flush().await?;
    Ok(())
}

/// Read the next request synchronously from stdin (used by `haiku-asr-worker`).
/// Returns `Ok(None)` on clean EOF.
pub fn read_request_sync<R: Read>(reader: &mut R) -> Result<Option<WorkerRequest>> {
    let mut head = [0u8; 5];
    let mut read = 0usize;
    while read < head.len() {
        let n = reader.read(&mut head[read..])?;
        if n == 0 {
            if read == 0 {
                return Ok(None);
            }
            bail!("unexpected EOF in request frame header");
        }
        read += n;
    }
    let tag = head[0];
    let len = u32::from_le_bytes(head[1..5].try_into().unwrap()) as usize;
    if len > MAX_FRAME_BYTES {
        bail!("frame payload exceeds safety cap: {len} bytes");
    }

    match tag {
        TAG_START_JOB => {
            let mut payload = vec![0u8; len];
            reader.read_exact(&mut payload)?;
            let req: StartJobRequest =
                serde_json::from_slice(&payload).context("decode StartJob")?;
            Ok(Some(WorkerRequest::StartJob(req)))
        }
        TAG_AUDIO_CHUNK => {
            if len < AUDIO_CHUNK_HEADER_LEN || !(len - AUDIO_CHUNK_HEADER_LEN).is_multiple_of(4) {
                bail!("invalid AudioChunk payload size: {len}");
            }
            let mut hdr_bytes = [0u8; AUDIO_CHUNK_HEADER_LEN];
            reader.read_exact(&mut hdr_bytes)?;
            let header = decode_chunk_header(&hdr_bytes)?;

            let pcm_len = (len - AUDIO_CHUNK_HEADER_LEN) / 4;
            let mut raw = vec![0u8; pcm_len * 4];
            reader.read_exact(&mut raw)?;
            let mut planar_pcm = Vec::with_capacity(pcm_len);
            for chunk in raw.chunks_exact(4) {
                planar_pcm.push(f32::from_le_bytes(chunk.try_into().unwrap()));
            }
            Ok(Some(WorkerRequest::AudioChunk { header, planar_pcm }))
        }
        TAG_FINISH_JOB => {
            let mut payload = vec![0u8; len];
            reader.read_exact(&mut payload)?;
            let req: JobIdRequest = serde_json::from_slice(&payload).context("decode FinishJob")?;
            Ok(Some(WorkerRequest::FinishJob { job_id: req.job_id }))
        }
        TAG_CANCEL_JOB => {
            let mut payload = vec![0u8; len];
            reader.read_exact(&mut payload)?;
            let req: JobIdRequest = serde_json::from_slice(&payload).context("decode CancelJob")?;
            Ok(Some(WorkerRequest::CancelJob { job_id: req.job_id }))
        }
        TAG_SHUTDOWN => {
            if len > 0 {
                let mut skip = vec![0u8; len];
                reader.read_exact(&mut skip)?;
            }
            Ok(Some(WorkerRequest::Shutdown))
        }
        other => bail!("unknown request frame tag: 0x{other:02x}"),
    }
}

/// Write a single JSONL event synchronously to stdout (used by `haiku-asr-worker`).
pub fn write_event_sync<W: Write>(writer: &mut W, event: &WorkerEvent) -> Result<()> {
    serde_json::to_writer(&mut *writer, event)?;
    writer.write_all(b"\n")?;
    writer.flush()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[tokio::test]
    async fn audio_chunk_round_trip() {
        let header = AudioChunkHeader {
            job_id: 42,
            seq: 3,
            base_sec: 90.0,
            pad_left_sec: 2.0,
            pad_right_sec: 2.0,
            channels: 2,
            sample_rate: 44100,
        };
        let pcm = vec![0.25_f32, -0.5, 0.75, -1.0];
        let mut buf = Vec::new();
        write_request_async(
            &mut buf,
            &WorkerRequest::AudioChunk {
                header: header.clone(),
                planar_pcm: pcm.clone(),
            },
        )
        .await
        .unwrap();

        let mut cursor = Cursor::new(buf);
        match read_request_sync(&mut cursor).unwrap().unwrap() {
            WorkerRequest::AudioChunk {
                header: decoded,
                planar_pcm,
            } => {
                assert_eq!(decoded, header);
                assert_eq!(planar_pcm, pcm);
            }
            other => panic!("unexpected frame: {other:?}"),
        }
        assert!(read_request_sync(&mut cursor).unwrap().is_none());
    }
}
