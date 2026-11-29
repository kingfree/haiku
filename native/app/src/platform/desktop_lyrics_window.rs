//! Desktop lyrics off macOS: an NSH overlay window of the app's own (frameless, transparent,
//! no taskbar entry, floating), drawn by the same engine as the main window. It follows the
//! shared policy of the AppKit panel: `desktop_lyrics::project` picks the lines,
//! `layout::build` fits their sizes (with the platform's text metrics) and the window's
//! height, `halo::derive` gives the readability shadow. The 36pt strip above the lyric box
//! carries the controls while the pointer is over an unlocked window; a locked window lets
//! the pointer through entirely (unlock from the dock, the settings or a shortcut).
//!
//! GTK 4 has no API for levels, the taskbar, workspaces or positions; on Linux `gtk_overlay`
//! sets them on the window itself, and lets a locked window take the pointer only at the
//! unlock button, which shows while the pointer is over the lyrics.
use crate::{
    core::CoreBridge,
    desktop_lyrics::{Action, project},
    settings::SettingsService,
};
use haiku_macos::desktop_lyrics::{
    DesktopLyricsEvent, LyricLine, Style, halo,
    layout::{self, LineKind},
};
use nsh_base::theme;
use nsh_core::{
    desktop::{WindowAttributes, WindowFrame, WindowKind, WindowPointerEvents, Workspaces},
    element::desktop::{self as desktop, WindowRef},
    prelude::*,
};
use std::{rc::Rc, time::Duration};

const ID: &str = "desktop-lyrics";
/// Also how `gtk_overlay` finds the GTK window.
pub(super) const TITLE: &str = "Haiku 桌面歌词";
const WIDTH: f32 = 640.;

thread_local!(static OPEN: std::cell::RefCell<Option<WindowRef>> = const { std::cell::RefCell::new(None) });
fn open() -> Option<WindowRef> {
    OPEN.with(|o| o.borrow().clone())
}
fn set_open(w: Option<WindowRef>) -> Option<WindowRef> {
    OPEN.with(|o| std::mem::replace(&mut *o.borrow_mut(), w))
}

/// Opens the window while `desktopLyrics.visible` holds; closing it any other way turns the
/// setting off, so the dock, the shortcut and the settings stay in step with it.
pub(super) fn initialize(bridge: Rc<CoreBridge>, settings: Instance<SettingsService>, native: bool) {
    if !native || !nsh_core::element::os().is_desktop() {
        return;
    }
    let Some(p) = crate::presentation::get() else { return };
    let visible = computed({
        let s = bridge.settings;
        move || s.with(|s| s.desktop_lyrics.visible)
    });
    cleanup(hide);
    effect(move || {
        let show = visible.get();
        match (show, open()) {
            (true, None) => {
                let bridge = bridge.clone();
                let p = p.clone();
                let settings = settings.clone();
                let on_closed = settings.clone();
                let w = desktop::open_window(
                    desktop::window()
                        .id(ID)
                        .kind(WindowKind::Overlay)
                        .title(TITLE.to_string())
                        .default_size(size(px(WIDTH), px(layout::TOP as f32 + 64.)))
                        .restore_bounds(true)
                        .attributes({
                            let s = bridge.settings;
                            move || attributes(s.with(|s| s.desktop_lyrics.locked))
                        })
                        .on_open_change(move |change| {
                            // The app's own `close()` follows the setting (or the exit) already
                            // and forgot the window: a reopened one may be the open one by now.
                            if change.reason == nsh_core::desktop::WindowCloseCause::Close {
                                return;
                            }
                            set_open(None);
                            let settings = on_closed.clone();
                            spawn(async move {
                                let _ = perform(&settings, Action::Patch(serde_json::json!({"desktopLyrics":{"visible":false}}))).await;
                            });
                        })
                        .content(move || content(bridge.clone(), p.clone(), settings.clone())),
                );
                set_open(w);
            }
            (false, Some(_)) => hide(),
            _ => {}
        }
    });
}

/// Closes the window (at exit) without touching the setting: it reopens next launch.
pub(super) fn hide() {
    if let Some(w) = set_open(None) {
        w.close();
    }
}

fn attributes(locked: bool) -> WindowAttributes {
    let mut a = WindowAttributes::default();
    a.movable = Some(true);
    a.taskbar = Some(false);
    a.workspaces = Some(Workspaces::All);
    a.transparent = Some(true);
    a.shadow = Some(false);
    // Linux: the input region passes the pointer through all but the unlock button.
    // Windows: `content` switches it as the cursor reaches the unlock button.
    if !cfg!(target_os = "windows") {
        let through = locked && !cfg!(target_os = "linux");
        a.pointer_events = Some(if through { WindowPointerEvents::None } else { WindowPointerEvents::Auto });
    }
    a
}

async fn perform(settings: &Instance<SettingsService>, action: Action) -> Result<(), String> {
    match action {
        Action::Patch(patch) => {
            SettingsService::update(settings.clone(), patch).await?;
        }
        Action::ShowApp => SettingsService::show_main_window(settings.clone()),
        Action::Settings => SettingsService::open_lyrics_settings(settings.clone()),
        // The core keeps this window's placement (`restore_bounds`); X11 keeps its own.
        Action::Position(_) | Action::None => {}
    }
    Ok(())
}

fn send(bridge: &Rc<CoreBridge>, settings: &Instance<SettingsService>, event: DesktopLyricsEvent) {
    let bridge = bridge.clone();
    let settings = settings.clone();
    spawn(async move {
        let result = async {
            let action = crate::desktop_lyrics::dispatch(&bridge.controller, &bridge.collections, event).await?;
            bridge.collections_revision.set(bridge.collections.revision());
            perform(&settings, action).await
        }
        .await;
        if let Err(e) = result {
            log::warn!("Desktop lyrics command: {e}");
        }
    });
}

/// What the window shows: the projection of the player, recomputed when the line changes.
#[derive(Clone, PartialEq)]
struct Lines {
    current: Option<LyricLine>,
    next: Option<LyricLine>,
    style: Style,
    playing: bool,
    favorite: bool,
    locked: bool,
}

/// One fitted row, rebuilt whenever its text, size or style changes (the key).
#[derive(Clone, PartialEq)]
struct Row {
    kind: LineKind,
    text: String,
    font_size: f64,
    style: Style,
    /// Current row with word timing: each word's (start, end) and its right edge.
    words: Vec<(f64, f64, f64)>,
}

fn content(bridge: Rc<CoreBridge>, p: Rc<crate::presentation::Presentation>, settings: Instance<SettingsService>) -> impl IntoElement {
    let win = desktop::current_window();
    // The window's own clock: the shared one pauses while the main window is hidden.
    let position = signal(bridge.controller.position_snapshot());
    {
        let controller = bridge.controller.clone();
        let state = bridge.state;
        spawn(async move {
            loop {
                let playing = state.with_untracked(|s| s.status == haiku_playback::Status::Playing && !s.buffering);
                if playing {
                    let frame = std::pin::pin!(async { let _ = next_frame().await; });
                    let tick = std::pin::pin!(timer(Duration::from_millis(40)));
                    futures::future::select(frame, tick).await;
                } else {
                    timer(Duration::from_millis(250)).await;
                }
                let now = controller.position_snapshot();
                if position.get_untracked() != now {
                    position.set(now);
                }
            }
        });
    }
    let (state, s, revision, lyrics, track) = (bridge.state, bridge.settings, bridge.collections_revision, p.lyrics, p.track);
    // Only the line index reads the clock, so a frame re-projects nothing.
    let line = computed(move || {
        let pos = position.get();
        lyrics.with(|l| if l.synced { l.lines.iter().rposition(|l| l.at <= pos) } else { None })
    });
    let collections = bridge.collections.clone();
    let lines = computed(move || {
        line.get();
        revision.get();
        let st = state.get();
        let d = s.with(|s| s.desktop_lyrics.clone());
        let (v, _) = project(&st, track.get().as_ref(), &lyrics.get(), &d, &collections, position.get_untracked());
        Lines { current: v.current, next: v.next, style: v.style, playing: v.playing, favorite: v.favorite, locked: v.locked }
    });
    let fitted = computed(move || {
        let l = lines.get();
        let font = |size: f64| format!("{} {size}px {}", weight(&l.style).0, family(&l.style));
        let fit = layout::build(&l.style, l.current.as_ref(), l.next.as_ref(), WIDTH as f64, |text, size| {
            (measure_text(&font(size), text).0 as f64, size * 1.3)
        });
        let rows = fit
            .rows
            .iter()
            .map(|r| {
                let mut words = Vec::new();
                if r.kind == LineKind::Current {
                    let mut prefix = String::new();
                    for (start, end, text) in l.current.iter().flat_map(|c| c.words.iter()) {
                        prefix.push_str(text);
                        words.push((*start, *end, measure_text(&font(r.font_size), &prefix).0 as f64));
                    }
                }
                Row { kind: r.kind, text: r.text.clone(), font_size: r.font_size, style: l.style.clone(), words }
            })
            .collect::<Vec<_>>();
        (rows, fit.height)
    });
    // The window follows the fitted height; GTK has no size-to-content.
    {
        let win = win.clone();
        let applied = stored(0_f64);
        effect(move || {
            let h = fitted.with(|f| f.1);
            if (h - applied.get()).abs() > 0.5 {
                applied.replace(h);
                win.set_bounds(WindowFrame { width: Some(px(WIDTH)), height: Some(px(h as f32)), ..Default::default() });
            }
        });
    }
    #[cfg(target_os = "linux")]
    super::gtk_overlay::attach(TITLE, bridge.data_root().join("haiku_state/desktop-lyrics-window.json"));
    let hovered = signal(false);
    // While locked the window hears the pointer only at the unlock button; X11 tells the rest.
    let over = signal(false);
    #[cfg(target_os = "linux")]
    {
        effect(move || super::gtk_overlay::set_locked(lines.with(|l| l.locked)));
        spawn(async move {
            loop {
                timer(Duration::from_millis(100)).await;
                let now = super::gtk_overlay::pointer_over();
                if over.get_untracked() != now {
                    over.set(now);
                }
            }
        });
    }
    // A click-through window hears no pointer on Windows: poll the cursor, and take the pointer
    // only while it is over the unlock button so the rest of the lyrics stay click-through.
    #[cfg(target_os = "windows")]
    {
        let grab = signal(false);
        let poll = win.clone();
        spawn(async move {
            loop {
                timer(Duration::from_millis(100)).await;
                let (now, at_button) = windows_pointer(&poll);
                if over.get_untracked() != now {
                    over.set(now);
                }
                if grab.get_untracked() != at_button {
                    grab.set(at_button);
                }
            }
        });
        let win = win.clone();
        effect(move || {
            let through = lines.with(|l| l.locked) && !grab.get();
            let mut a = WindowAttributes::default();
            a.pointer_events = Some(if through { WindowPointerEvents::None } else { WindowPointerEvents::Auto });
            win.set(a);
        });
    }
    // Windows may miss the leave once the window turns click-through again: trust the poll.
    let near = move || if cfg!(target_os = "windows") { over.get() } else { hovered.get() || over.get() };
    let style = move || lines.with(|l| l.style.clone());
    view()
        .size_full()
        .flex_col()
        .on_mouse_enter(move |_: &MouseEvent| hovered.set(true))
        .on_mouse_leave(move |_: &MouseEvent| hovered.set(false))
        .child(
            view()
                .h(px(layout::TOP as f32))
                .flex_row()
                .items_center()
                .justify_center()
                .child(when(move || hovered.get() && !lines.with(|l| l.locked), {
                    let (bridge, settings) = (bridge.clone(), settings.clone());
                    move || toolbar(bridge.clone(), settings.clone(), lines)
                }))
                .child(when(move || near() && lines.with(|l| l.locked), {
                    let (bridge, settings) = (bridge.clone(), settings.clone());
                    move || {
                        let (bridge, settings) = (bridge.clone(), settings.clone());
                        pill().child(
                            crate::player_controls::compact_surface_control("解锁桌面歌词", "unlock", true.into())
                                .on_press(move || send(&bridge, &settings, DesktopLyricsEvent::Unlock)),
                        )
                    }
                })),
        )
        .child(
            view()
                .flex_1()
                .flex_col()
                .justify_center()
                .gap(px(4.))
                .window_drag(true)
                .overflow_hidden()
                .rounded(move || px(lines.with(|l| l.style.corner_radius) as f32))
                .bg(move || {
                    let st = style();
                    let alpha = match st.background.as_str() {
                        "solid" => st.background_opacity.clamp(0., 1.) as f32,
                        // No system material here: a soft scrim stands in for the blur.
                        "liquid" | "blur" => 0.32 * st.blur_strength.clamp(0., 1.) as f32,
                        _ => 0.,
                    };
                    Hsla::from(Rgba { r: 0., g: 0., b: 0., a: alpha })
                })
                .child(each(
                    move || fitted.with(|f| f.0.iter().cloned().enumerate().collect::<Vec<_>>()),
                    // A repeated line has new word times: its first one keys it apart.
                    |(i, r)| (*i, format!("{:?}|{}|{}|{:?}|{:?}", r.kind, r.text, r.font_size, r.style, r.words.first().map(|w| w.0))),
                    move |item, _| row(item.get_untracked().1, position),
                )),
        )
}

fn toolbar(bridge: Rc<CoreBridge>, settings: Instance<SettingsService>, lines: Memo<Lines>) -> impl IntoElement {
    let button = {
        let (bridge, settings) = (bridge.clone(), settings.clone());
        move |label: &'static str, icon: &'static str, event: fn() -> DesktopLyricsEvent| {
            let (bridge, settings) = (bridge.clone(), settings.clone());
            crate::player_controls::compact_surface_control(label, icon, true.into())
                .on_press(move || send(&bridge, &settings, event()))
        }
    };
    pill()
        .gap(px(2.))
        .px(px(6.))
        .child(button("上一首", "previous", || DesktopLyricsEvent::Prev))
        .child({
            let bridge = bridge.clone();
            let settings = settings.clone();
            crate::player_controls::compact_surface_control(
                move || -> SharedString { if lines.with(|l| l.playing) { "暂停" } else { "播放" }.into() },
                move || -> SharedString { if lines.with(|l| l.playing) { "pause" } else { "play" }.into() },
                true.into(),
            )
            .on_press(move || send(&bridge, &settings, DesktopLyricsEvent::Toggle))
        })
        .child(button("下一首", "next", || DesktopLyricsEvent::Next))
        .child({
            let bridge = bridge.clone();
            let settings = settings.clone();
            crate::player_controls::compact_surface_control(
                move || -> SharedString { if lines.with(|l| l.favorite) { "取消喜欢" } else { "喜欢" }.into() },
                move || -> SharedString { if lines.with(|l| l.favorite) { "heart-filled" } else { "heart" }.into() },
                true.into(),
            )
            .on_press(move || send(&bridge, &settings, DesktopLyricsEvent::ToggleFavorite))
        })
        .child(button("锁定桌面歌词", "lock", || DesktopLyricsEvent::Lock))
        .child(button("显示主窗口", "music", || DesktopLyricsEvent::ShowApp))
        .child(button("桌面歌词设置", "settings", || DesktopLyricsEvent::Settings))
        .child(button("关闭桌面歌词", "close", || DesktopLyricsEvent::Close))
}

/// The controls' black capsule: it reads over any desktop, as the lyrics' halo does.
/// Whether the cursor is over the window, and over the unlock button's spot (top strip, centered).
#[cfg(target_os = "windows")]
fn windows_pointer(win: &WindowRef) -> (bool, bool) {
    #[repr(C)]
    struct Pt {
        x: i32,
        y: i32,
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetCursorPos(point: *mut Pt) -> i32;
    }
    let Some(state) = win.state().filter(|s| s.visible) else { return (false, false) };
    let mut p = Pt { x: 0, y: 0 };
    if unsafe { GetCursorPos(&mut p) } == 0 {
        return (false, false);
    }
    // The cursor is in device pixels; the bounds are in points.
    let scale = state.scale_factor.max(0.5);
    let (x, y) = (p.x as f32 / scale, p.y as f32 / scale);
    let b = state.content_bounds;
    let (left, top) = (b.origin.x.0, b.origin.y.0);
    let (w, h) = (b.size.width.0, b.size.height.0);
    let inside = x >= left && x < left + w && y >= top && y < top + h;
    let at_button = inside && y < top + layout::TOP as f32 && (x - (left + w / 2.)).abs() < 40.;
    (inside, at_button)
}

fn pill() -> nsh_core::element::View {
    view()
        .flex_row()
        .items_center()
        .justify_center()
        .h(px(32.))
        .rounded_full()
        .bg(Hsla::from(Rgba { r: 0., g: 0., b: 0., a: 0.88 }))
        .border_1()
        .border_color(move || theme().color("dock-on-dark-border").unwrap())
}

fn rgb(c: (f64, f64, f64), a: f64) -> Hsla {
    Hsla::from(Rgba { r: c.0 as f32, g: c.1 as f32, b: c.2 as f32, a: a as f32 })
}

fn family(style: &Style) -> String {
    if style.font_family.trim().is_empty() {
        tokens().font("font-sans").map(|s| s.to_string()).unwrap_or_else(|| "system-ui".into())
    } else {
        format!("\"{}\"", style.font_family.replace('"', ""))
    }
}

fn weight(style: &Style) -> FontWeight {
    match style.font_weight {
        w if w < -0.2 => FontWeight::LIGHT,
        w if w < 0.12 => FontWeight::NORMAL,
        w if w < 0.27 => FontWeight::MEDIUM,
        w if w < 0.35 => FontWeight::SEMIBOLD,
        _ => FontWeight::BOLD,
    }
}

/// One text shadow stands in for the AppKit stroke and shadow: GTK draws one layer.
fn shadow(style: &Style, font_size: f64) -> Vec<TextShadow> {
    let text = style.text_color.unwrap_or(halo::DEFAULT_TEXT);
    let highlight = style.highlight_color.unwrap_or(halo::DEFAULT_HIGHLIGHT);
    let h = halo::derive(text, highlight, font_size, style.font_weight, style.outline);
    let color = |(r, g, b, a): halo::Rgba| Rgba { r: r as f32, g: g as f32, b: b as f32, a: a as f32 }.into();
    if style.outline {
        vec![TextShadow { color: color(h.stroke), offset_x: px(0.), offset_y: px(0.), radius: px((font_size * 0.08).clamp(1.5, 3.) as f32) }]
    } else if style.shadow {
        vec![TextShadow { color: color(h.shadow), offset_x: px(0.), offset_y: px(h.shadow_offset as f32), radius: px(h.shadow_radius as f32) }]
    } else {
        vec![]
    }
}

fn row(r: Row, position: Signal<f64>) -> impl IntoElement {
    let text_color = r.style.text_color.unwrap_or(halo::DEFAULT_TEXT);
    // Secondary rows sit back, as the panel's do.
    let base = rgb(text_color, if r.kind == LineKind::Current { 1. } else { 0.82 });
    let highlight = rgb(r.style.highlight_color.unwrap_or(halo::DEFAULT_HIGHLIGHT), 1.);
    let label = {
        let (content, size, family, weight, shadows) =
            (SharedString::from(r.text.clone()), px(r.font_size as f32), SharedString::from(family(&r.style)), weight(&r.style), shadow(&r.style, r.font_size));
        move || {
            text(content.clone())
                .text_size(size)
                .font_family(family.clone())
                .font_weight(weight)
                .number_of_lines(1_u32)
                .text_shadow(shadows.clone())
        }
    };
    let line = view().relative().overflow_hidden().child(label().text_color(base));
    let words = Rc::new(r.words);
    let line = if words.is_empty() {
        line
    } else {
        // The sung part: the line again in the highlight color, clipped to the width the
        // words up to now take.
        let width = signal(0_f32);
        line.on_layout(move |b: &Bounds<Points>| width.set(b.size.width.0)).child(
            view()
                .absolute()
                .left_0()
                .top_0()
                .bottom_0()
                .overflow_hidden()
                .pointer_events(PointerEvents::None)
                .w(move || px(sung(&words, position.get()) as f32))
                .child(label().w(move || px(width.get())).text_color(highlight)),
        )
    };
    let row = view().w_full().px(px(layout::PAD_X as f32)).flex_row();
    if r.style.layout == "left" { row.justify_start() } else { row.justify_center() }.child(line)
}

/// The sung width at `now`: words' right edges, interpolated inside the word being sung.
fn sung(words: &[(f64, f64, f64)], now: f64) -> f64 {
    let mut left = 0.;
    for &(start, end, right) in words {
        if now < start {
            break;
        }
        if end <= start || now >= end {
            left = right;
            continue;
        }
        return left + (right - left) * ((now - start) / (end - start));
    }
    left
}

#[cfg(test)]
mod tests {
    #[test]
    fn sung_width_follows_word_timing() {
        let words = [(0., 1., 20.), (1., 2., 60.)];
        assert_eq!(super::sung(&words, -1.), 0.);
        assert_eq!(super::sung(&words, 0.5), 10.);
        assert_eq!(super::sung(&words, 1.5), 40.);
        assert_eq!(super::sung(&words, 3.), 60.);
    }
}
