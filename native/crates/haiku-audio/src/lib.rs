//! Haiku audio domain boundary.
pub mod effects;
pub mod loudness;
pub mod media_cache;
pub mod playback;
pub mod player;

// Oboe links libc++ statically. Its ABI symbols must also reach the final Android host library.
#[cfg(target_os = "android")]
#[link(name = "c++abi", kind = "static", modifiers = "-bundle")]
unsafe extern "C" {}
