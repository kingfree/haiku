//! Safe Rust FFI wrapper for `sherpa-onnx` v2.0.3 `OfflineSourceSeparation` C API.

use anyhow::{Result, bail};
use std::{
    ffi::{CString, c_char, c_float, c_void},
    path::Path,
    ptr,
    slice,
};

#[repr(C)]
struct SpleeterModelConfig {
    vocals: *const c_char,
    accompaniment: *const c_char,
}

#[repr(C)]
struct UvrModelConfig {
    model: *const c_char,
}

#[repr(C)]
struct SourceSeparationModelConfig {
    spleeter: SpleeterModelConfig,
    uvr: UvrModelConfig,
    num_threads: i32,
    debug: i32,
    provider: *const c_char,
}

#[repr(C)]
struct SourceSeparationConfig {
    model: SourceSeparationModelConfig,
}

#[repr(C)]
struct SourceSeparationStem {
    samples: *const *const c_float,
    num_channels: i32,
    n: i32,
}

#[repr(C)]
struct SourceSeparationOutput {
    stems: *const SourceSeparationStem,
    num_stems: i32,
    sample_rate: i32,
}

unsafe extern "C" {
    fn SherpaOnnxCreateOfflineSourceSeparation(
        config: *const SourceSeparationConfig,
    ) -> *const c_void;
    fn SherpaOnnxDestroyOfflineSourceSeparation(ss: *const c_void);
    fn SherpaOnnxOfflineSourceSeparationProcess(
        ss: *const c_void,
        samples: *const *const c_float,
        num_channels: i32,
        num_samples: i32,
        sample_rate: i32,
    ) -> *const SourceSeparationOutput;
    fn SherpaOnnxDestroySourceSeparationOutput(p: *const SourceSeparationOutput);
}

pub struct SpleeterSeparator {
    ptr: *const c_void,
}

impl SpleeterSeparator {
    pub fn create(vocals: &Path, accompaniment: &Path, num_threads: i32) -> Result<Self> {
        let c_vocals = CString::new(vocals.to_string_lossy().as_bytes())?;
        let c_acc = CString::new(accompaniment.to_string_lossy().as_bytes())?;
        let c_empty = CString::new("")?;
        let c_provider = CString::new("cpu")?;

        let cfg = SourceSeparationConfig {
            model: SourceSeparationModelConfig {
                spleeter: SpleeterModelConfig {
                    vocals: c_vocals.as_ptr(),
                    accompaniment: c_acc.as_ptr(),
                },
                uvr: UvrModelConfig {
                    model: c_empty.as_ptr(),
                },
                num_threads,
                debug: 0,
                provider: c_provider.as_ptr(),
            },
        };

        let ptr = unsafe { SherpaOnnxCreateOfflineSourceSeparation(&cfg) };
        if ptr.is_null() {
            bail!("创建 Spleeter 人声分离会话失败");
        }
        Ok(Self { ptr })
    }

    /// Separate planar multi-channel audio (`channels` slices of equal length `frames`),
    /// returning `(output_sample_rate, mono_vocals)`.
    pub fn extract_mono_vocals(
        &self,
        planar_pcm: &[f32],
        channels: usize,
        sample_rate: i32,
    ) -> Result<(i32, Vec<f32>)> {
        if channels == 0 || planar_pcm.is_empty() || !planar_pcm.len().is_multiple_of(channels) {
            return Ok((sample_rate, Vec::new()));
        }
        let frames = planar_pcm.len() / channels;
        // Spleeter expects stereo (2 channels); duplicate mono cleanly if needed.
        let (ptrs, _mono_dup): (Vec<*const c_float>, Option<Vec<f32>>) = if channels == 1 {
            let dup = planar_pcm.to_vec();
            let p = vec![planar_pcm.as_ptr(), dup.as_ptr()];
            (p, Some(dup))
        } else {
            let p = (0..channels)
                .map(|c| unsafe { planar_pcm.as_ptr().add(c * frames) })
                .collect();
            (p, None)
        };

        let out = unsafe {
            SherpaOnnxOfflineSourceSeparationProcess(
                self.ptr,
                ptrs.as_ptr(),
                ptrs.len() as i32,
                frames as i32,
                sample_rate,
            )
        };
        if out.is_null() {
            bail!("Spleeter 人声分离执行失败");
        }

        struct OutputGuard(*const SourceSeparationOutput);
        impl Drop for OutputGuard {
            fn drop(&mut self) {
                unsafe { SherpaOnnxDestroySourceSeparationOutput(self.0) }
            }
        }
        let _guard = OutputGuard(out);

        let (out_sr, mono) = unsafe {
            let out_ref = &*out;
            if out_ref.num_stems <= 0 || out_ref.stems.is_null() {
                bail!("Spleeter 未返回有效人声轨");
            }
            // Stem 0 is always vocals for Spleeter 2-stems.
            let vocal = &*out_ref.stems;
            if vocal.num_channels <= 0 || vocal.n <= 0 || vocal.samples.is_null() {
                return Ok((out_ref.sample_rate, Vec::new()));
            }
            let n = vocal.n as usize;
            let ch = vocal.num_channels as usize;
            let ch_ptrs = slice::from_raw_parts(vocal.samples, ch);
            let mut mono = vec![0.0_f32; n];
            let scale = 1.0 / (ch as f32);
            for &cp in ch_ptrs {
                if cp == ptr::null() {
                    continue;
                }
                let s = slice::from_raw_parts(cp, n);
                for (dst, &src) in mono.iter_mut().zip(s.iter()) {
                    *dst += src * scale;
                }
            }
            (out_ref.sample_rate, mono)
        };

        Ok((out_sr, mono))
    }
}

impl Drop for SpleeterSeparator {
    fn drop(&mut self) {
        if !self.ptr.is_null() {
            unsafe { SherpaOnnxDestroyOfflineSourceSeparation(self.ptr) }
        }
    }
}
