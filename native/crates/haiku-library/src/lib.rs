//! Haiku library domain boundary.
pub mod local_scan;
pub mod repair;
pub mod tags;
pub mod service;

#[cfg(any(test, feature = "test-support"))]
pub mod test_support;
