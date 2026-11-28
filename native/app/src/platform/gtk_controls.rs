//! Linux: the app draws its own window buttons (`WindowControls` in `src/ui/Chrome.tsx`).
//! NSH overlays GTK's `WindowControls` on a hidden title bar; their symbolic icons follow the
//! desktop theme, not the app's (invisible on light pages, cramped over Now Playing), and they
//! sit on top of the app's own buttons. An empty decoration layout for this process empties
//! them: NSH then hides them and reports `titleBar().right` as 0.
use std::ffi::{c_char, c_int, c_uint, c_void};

#[link(name = "gtk-4")]
unsafe extern "C" {
    fn gtk_settings_get_default() -> *mut c_void;
}
#[link(name = "gobject-2.0")]
unsafe extern "C" {
    fn g_object_set(object: *mut c_void, first_property: *const c_char, ...);
}
#[link(name = "glib-2.0")]
unsafe extern "C" {
    fn g_idle_add(function: extern "C" fn(*mut c_void) -> c_int, data: *mut c_void) -> c_uint;
}

extern "C" fn apply(_: *mut c_void) -> c_int {
    // SAFETY: runs on GTK's main loop, after GTK is initialized (it returns null otherwise).
    unsafe {
        let settings = gtk_settings_get_default();
        if !settings.is_null() {
            g_object_set(settings, c"gtk-decoration-layout".as_ptr(), c":".as_ptr(), std::ptr::null::<c_char>());
        }
    }
    0 // G_SOURCE_REMOVE
}

/// Callable from any thread: GTK state is only touched on its main loop.
pub fn hide_system_window_controls() {
    // SAFETY: g_idle_add is thread-safe; `apply` ignores its data.
    unsafe { g_idle_add(apply, std::ptr::null_mut()); }
}
