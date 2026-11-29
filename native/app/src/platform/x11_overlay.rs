//! X11: what GTK 4 has no API for, set on the desktop lyrics window itself: above the other
//! windows, on every workspace, out of the taskbar and the pager (EWMH `_NET_WM_STATE`), and
//! where the user left it (GTK 4 neither places a window nor tells where it is). Xlib comes
//! from GTK's own process (`dlsym`), so there is no link-time X11 dependency; on Wayland the
//! surface is no `GdkX11Surface` and nothing happens: the compositor decides.
//!
//! Everything runs on GTK's main loop: a 500 ms timer finds the window by its title, applies
//! the states once it is mapped, then saves its origin (X pixels) whenever it moved, until
//! the window is gone.
use std::{
    ffi::{CStr, CString, c_char, c_int, c_long, c_uint, c_ulong, c_void},
    path::PathBuf,
    sync::Mutex,
};

#[repr(C)]
struct GList {
    data: *mut c_void,
    next: *mut GList,
    prev: *mut GList,
}
#[repr(C)]
#[derive(Default)]
struct GdkRectangle {
    x: c_int,
    y: c_int,
    width: c_int,
    height: c_int,
}

#[link(name = "gtk-4")]
unsafe extern "C" {
    fn gtk_window_list_toplevels() -> *mut GList;
    fn gtk_window_get_title(window: *mut c_void) -> *const c_char;
    fn gtk_widget_get_mapped(widget: *mut c_void) -> c_int;
    fn gtk_widget_get_width(widget: *mut c_void) -> c_int;
    fn gtk_widget_get_height(widget: *mut c_void) -> c_int;
    fn gtk_native_get_surface(native: *mut c_void) -> *mut c_void;
    fn gdk_surface_get_display(surface: *mut c_void) -> *mut c_void;
    fn gdk_surface_get_scale_factor(surface: *mut c_void) -> c_int;
    fn gdk_display_get_monitors(display: *mut c_void) -> *mut c_void;
    fn gdk_monitor_get_geometry(monitor: *mut c_void, geometry: *mut GdkRectangle);
}
#[link(name = "gio-2.0")]
unsafe extern "C" {
    fn g_list_model_get_item(list: *mut c_void, position: c_uint) -> *mut c_void;
}
#[link(name = "gobject-2.0")]
unsafe extern "C" {
    fn g_type_name_from_instance(instance: *mut c_void) -> *const c_char;
    fn g_object_unref(object: *mut c_void);
}
#[link(name = "glib-2.0")]
unsafe extern "C" {
    fn g_list_free(list: *mut GList);
    fn g_timeout_add(interval: c_uint, function: extern "C" fn(*mut c_void) -> c_int, data: *mut c_void) -> c_uint;
}
unsafe extern "C" {
    fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
}

type Display = c_void;
type Window = c_ulong;
type Atom = c_ulong;

/// Xlib's `XClientMessageEvent`, padded to the size of an `XEvent` (24 longs).
#[repr(C)]
struct ClientMessage {
    kind: c_int,
    serial: c_ulong,
    send_event: c_int,
    display: *mut Display,
    window: Window,
    message_type: Atom,
    format: c_int,
    data: [c_long; 5],
    _pad: [c_long; 12],
}

struct Xlib {
    xid: unsafe extern "C" fn(*mut c_void) -> Window,
    xdisplay: unsafe extern "C" fn(*mut c_void) -> *mut Display,
    intern: unsafe extern "C" fn(*mut Display, *const c_char, c_int) -> Atom,
    root: unsafe extern "C" fn(*mut Display) -> Window,
    send: unsafe extern "C" fn(*mut Display, Window, c_int, c_long, *mut ClientMessage) -> c_int,
    move_window: unsafe extern "C" fn(*mut Display, Window, c_int, c_int) -> c_int,
    translate: unsafe extern "C" fn(*mut Display, Window, Window, c_int, c_int, *mut c_int, *mut c_int, *mut Window) -> c_int,
    flush: unsafe extern "C" fn(*mut Display) -> c_int,
}

impl Xlib {
    fn get() -> Option<Self> {
        unsafe fn sym<T>(name: &CStr) -> Option<T> {
            // SAFETY: RTLD_DEFAULT (null) searches the process's global scope; the caller
            // gives the symbol's C signature as `T`, a function pointer.
            let p = unsafe { dlsym(std::ptr::null_mut(), name.as_ptr()) };
            (!p.is_null()).then(|| unsafe { std::mem::transmute_copy(&p) })
        }
        // SAFETY: each type is the documented signature of the symbol.
        unsafe {
            Some(Self {
                xid: sym(c"gdk_x11_surface_get_xid")?,
                xdisplay: sym(c"gdk_x11_display_get_xdisplay")?,
                intern: sym(c"XInternAtom")?,
                root: sym(c"XDefaultRootWindow")?,
                send: sym(c"XSendEvent")?,
                move_window: sym(c"XMoveWindow")?,
                translate: sym(c"XTranslateCoordinates")?,
                flush: sym(c"XFlush")?,
            })
        }
    }
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Copy, PartialEq)]
struct Origin {
    x: i32,
    y: i32,
}

struct Job {
    title: CString,
    path: PathBuf,
    saved: Option<Origin>,
    applied: bool,
    /// Ticks without the window: it has not shown yet, or it closed.
    missing: u32,
}

static JOB: Mutex<Option<Job>> = Mutex::new(None);

/// Follows the window titled `title` (re-attaching replaces the previous one).
pub(super) fn attach(title: &str, path: PathBuf) {
    let saved = match haiku_store::json_file::read::<Origin>(&path) {
        Ok(o) => o,
        Err(e) => {
            log::warn!("Desktop lyrics window position: {e}");
            None
        }
    };
    let Ok(title) = CString::new(title) else { return };
    let mut job = JOB.lock().unwrap();
    let running = job.is_some();
    *job = Some(Job { title, path, saved, applied: false, missing: 0 });
    if !running {
        // SAFETY: g_timeout_add is thread-safe; `tick` ignores its data.
        unsafe { g_timeout_add(500, tick, std::ptr::null_mut()) };
    }
}

/// The toplevel titled `title`, if it is mapped.
unsafe fn find(title: &CStr) -> Option<*mut c_void> {
    // SAFETY: main loop; the list is a snapshot of borrowed windows, freed here.
    unsafe {
        let list = gtk_window_list_toplevels();
        let mut found = None;
        let mut node = list;
        while !node.is_null() {
            let w = (*node).data;
            let t = gtk_window_get_title(w);
            if !t.is_null() && CStr::from_ptr(t) == title && gtk_widget_get_mapped(w) != 0 {
                found = Some(w);
            }
            node = (*node).next;
        }
        g_list_free(list);
        found
    }
}

extern "C" fn tick(_: *mut c_void) -> c_int {
    let mut guard = JOB.lock().unwrap();
    let Some(job) = guard.as_mut() else { return 0 };
    // SAFETY: GTK's main loop, GTK initialized (a window of the app's asked for this).
    let window = unsafe { find(&job.title) };
    let Some(window) = window else {
        job.missing += 1;
        // Gone once it showed, or never showed within 15 s.
        if job.applied || job.missing > 30 {
            *guard = None;
            return 0; // G_SOURCE_REMOVE
        }
        return 1;
    };
    job.missing = 0;
    // SAFETY: as above; the X11 calls take the display and window GDK gives.
    unsafe {
        let surface = gtk_native_get_surface(window);
        if surface.is_null() {
            return 1;
        }
        let kind = g_type_name_from_instance(surface);
        if kind.is_null() || CStr::from_ptr(kind) != c"GdkX11Surface" {
            *guard = None;
            return 0;
        }
        let Some(x) = Xlib::get() else {
            *guard = None;
            return 0;
        };
        let display = (x.xdisplay)(gdk_surface_get_display(surface));
        let xid = (x.xid)(surface);
        let root = (x.root)(display);
        if !job.applied {
            job.applied = true;
            let atom = |name: &CStr| (x.intern)(display, name.as_ptr(), 0);
            let state = atom(c"_NET_WM_STATE");
            for pair in [
                [c"_NET_WM_STATE_ABOVE", c"_NET_WM_STATE_STICKY"],
                [c"_NET_WM_STATE_SKIP_TASKBAR", c"_NET_WM_STATE_SKIP_PAGER"],
            ] {
                let mut e = ClientMessage {
                    kind: 33, // ClientMessage
                    serial: 0,
                    send_event: 1,
                    display,
                    window: xid,
                    message_type: state,
                    format: 32,
                    data: [1 /* _NET_WM_STATE_ADD */, atom(pair[0]) as c_long, atom(pair[1]) as c_long, 1, 0],
                    _pad: [0; 12],
                };
                // SubstructureRedirectMask | SubstructureNotifyMask
                (x.send)(display, root, 0, (1 << 20) | (1 << 19), &mut e);
            }
            let to = job.saved.unwrap_or_else(|| {
                // Bottom center of the first monitor.
                let scale = gdk_surface_get_scale_factor(surface).max(1);
                let mut g = GdkRectangle::default();
                let monitor = g_list_model_get_item(gdk_display_get_monitors(gdk_surface_get_display(surface)), 0);
                if !monitor.is_null() {
                    gdk_monitor_get_geometry(monitor, &mut g);
                    g_object_unref(monitor);
                }
                let (w, h) = (gtk_widget_get_width(window), gtk_widget_get_height(window));
                Origin {
                    x: (g.x + (g.width - w) / 2) * scale,
                    y: (g.y + g.height - h - 96) * scale,
                }
            });
            (x.move_window)(display, xid, to.x, to.y);
            (x.flush)(display);
            job.saved = Some(to);
            return 1;
        }
        let (mut ox, mut oy, mut child) = (0, 0, 0);
        if (x.translate)(display, xid, root, 0, 0, &mut ox, &mut oy, &mut child) != 0 {
            let now = Origin { x: ox, y: oy };
            if job.saved != Some(now) {
                job.saved = Some(now);
                if let Err(e) = haiku_store::json_file::write(&job.path, &now) {
                    log::warn!("Desktop lyrics window position: {e}");
                }
            }
        }
    }
    1 // G_SOURCE_CONTINUE
}
