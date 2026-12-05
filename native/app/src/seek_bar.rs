//! Pointer seeking captures geometry once and keeps preview separate from the clock.
use nsh_base::theme;
use nsh_core::{
    AccessibilityRole, AccessibilityValue, PointerEvents, TouchEvent, TouchPhase, prelude::*,
};

/// A clock-driven seek control; position and buffered are Rust bindings in production.
#[derive(Clone, Copy, Debug, PartialEq, Props)]
pub struct SeekBarProps {
    /// Current position in seconds.
    #[prop(default)]
    pub position: Prop<f64>,
    /// Known duration in seconds; zero/unknown disables seeking.
    #[prop(default)]
    pub duration: Prop<f64>,
    /// Buffered fraction, independent of played position.
    #[prop(default)]
    pub buffered: Prop<f64>,
    /// Use the cover-derived progress roles.
    #[prop(default)]
    pub now_playing: Prop<bool>,
    /// Place elapsed and duration labels beside the track instead of below it.
    #[prop(default)]
    pub inline_times: Prop<bool>,
    /// Use the mobile time labels and touch target.
    #[prop(default)]
    pub mobile: Prop<bool>,
    /// Reference immersive progress geometry.
    #[prop(default)]
    pub immersive: Prop<bool>,
}
/// User intent; emitted once at the end of an activated primary drag.
#[derive(Clone, Debug, PartialEq, Event)]
pub enum SeekBarEvent {
    /// Seek to a clamped position in seconds.
    #[args(seconds)]
    Seek(f64),
}
#[derive(Clone, Copy)]
struct Drag {
    down: f32,
    left: f32,
    width: f32,
    duration: f64,
    active: bool,
}
pub(crate) fn time(seconds: f64) -> String {
    let seconds = if seconds.is_finite() {
        seconds.max(0.) as u64
    } else {
        0
    };
    format!("{}:{:02}", seconds / 60, seconds % 60)
}
/// Independent buffer/played layers with a one-point activation threshold.
#[component]
pub fn SeekBar(props: SeekBarProps, cx: Scope<SeekBarEvent>) -> impl IntoElement {
    let width = stored(0_f32);
    let drag = stored(None::<Drag>);
    let preview = signal(None::<f64>);
    let focused = signal(false);
    let valid = computed(move || props.duration.get().is_finite() && props.duration.get() > 0.);
    // Quantize the played ratio to 0.1% and labels to whole seconds so 60Hz audio progress ticks
    // do not dirty native layout or allocate formatted time strings on unchanged frames.
    let played_milli = computed(move || {
        if valid.get() {
            ((preview.get().unwrap_or(props.position.get()) / props.duration.get()).clamp(0., 1.)
                * 1000.)
                .round() as i32
        } else {
            0
        }
    });
    let played = move || percentage(played_milli.get() as f32 * 0.001);
    let shown_second = computed(move || {
        let s = preview.get().unwrap_or(props.position.get());
        if s.is_finite() {
            s.max(0.) as u64
        } else {
            0
        }
    });
    let duration_second = computed(move || {
        let d = props.duration.get();
        if d.is_finite() {
            d.max(0.) as u64
        } else {
            0
        }
    });
    let thumb = || theme().tokens().number("mobile-seek-thumb").unwrap();
    let muted = move || {
        if props.mobile.get() {
            theme().color("mobile-player-secondary").unwrap()
        } else if props.now_playing.get() {
            theme().color("now-playing-muted").unwrap()
        } else {
            theme().muted_foreground
        }
    };
    effect(move || {
        if !focused.get() || !valid.get() {
            return;
        }
        for (key, offset) in [("left", -5.), ("right", 5.)] {
            on_key(key, move |_| {
                cx.emit(SeekBarEvent::Seek(
                    (props.position.get_untracked() + offset)
                        .clamp(0., props.duration.get_untracked()),
                ))
            });
        }
    });
    view()
        .gap_1()
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .child(when(
                    move || props.inline_times.get(),
                    move || {
                        text(move || time(shown_second.get() as f64))
                            .test_id("seek-time")
                            .w_9()
                            .flex_shrink_0()
                            .text_xs()
                            .text_color(muted)
                    },
                ))
                .child(
                    view()
                        .test_id("seek-track")
                        .flex_1()
                        .min_w_0()
                        .h(move || px(if props.mobile.get() { theme().tokens().number("mobile-player-header").unwrap() } else if props.immersive.get() { 20. } else { 24. }))
                        .justify_center()
                        .focusable(true)
                        .role(AccessibilityRole::Adjustable)
                        .label("播放进度")
                        .accessibility_value(move || {
                            let now = shown_second.get();
                            Some(AccessibilityValue {
                                min: Some(0.),
                                max: Some(duration_second.get() as f32),
                                now: Some(now as f32),
                                text: Some(time(now as f64).into()),
                            })
                        })
                        .on_focus(move || focused.set(true))
                        .on_blur(move || focused.set(false))
                        .app_class("focus-visible:outline-2 focus-visible:outline-ring")
                        .opacity(move || if valid.get() { 1_f32 } else { 0.4_f32 })
                        .on_layout(move |b: &Bounds<Points>| {
                            width.replace(b.size.width.0);
                        })
                        .on_touch(move |event: &TouchEvent| {
                            let Some(point) = event.points.iter().find(|p| p.changed) else {
                                return;
                            };
                            match event.phase {
                                TouchPhase::Start => {
                                    if valid.get() && width.get() > 0. {
                                        drag.replace(Some(Drag {
                                            down: point.page.x.0,
                                            left: point.page.x.0 - point.location.x.0,
                                            width: width.get(),
                                            duration: props.duration.get_untracked(),
                                            active: false,
                                        }));
                                    }
                                }
                                TouchPhase::Move => {
                                    drag.with(|held| {
                                        if let Some(d) = held {
                                            d.active |= (point.page.x.0 - d.down).abs() >= 1.;
                                            if d.active {
                                                preview.set(Some(
                                                    ((point.page.x.0 - d.left) / d.width)
                                                        .clamp(0., 1.)
                                                        as f64
                                                        * d.duration,
                                                ));
                                            }
                                        }
                                    });
                                }
                                TouchPhase::End => {
                                    if let Some(d) = drag.replace(None) {
                                        if d.active {
                                            let seconds = ((point.page.x.0 - d.left) / d.width)
                                                .clamp(0., 1.)
                                                as f64
                                                * d.duration;
                                            cx.emit(SeekBarEvent::Seek(seconds));
                                        }
                                    }
                                    preview.set(None);
                                }
                                TouchPhase::Cancel => {
                                    drag.replace(None);
                                    preview.set(None);
                                }
                            }
                        })
                        .child(
                            view()
                                .h(move || px(if props.mobile.get() { theme().tokens().number("mobile-seek-rail").unwrap() } else { 4. }))
                                .rounded_full()
                                .overflow_hidden()
                                .bg(move || {
                                    if props.mobile.get() {
                                        theme().color("mobile-player-weak").unwrap()
                                    } else if props.immersive.get() {
                                        theme().color("now-playing-progress-track").unwrap()
                                    } else if props.now_playing.get() {
                                        theme().color("now-playing-surface").unwrap()
                                    } else {
                                        theme().muted
                                    }
                                })
                                .pointer_events(PointerEvents::None)
                                .child(
                                    view()
                                        .absolute()
                                        .top_0()
                                        .bottom_0()
                                        .left_0()
                                        .w(move || {
                                            percentage(props.buffered.get().clamp(0., 1.) as f32)
                                        })
                                        .bg(move || {
                                            theme()
                                                .color(if props.mobile.get() {
                                                    "mobile-player-secondary"
                                                } else if props.immersive.get() {
                                                    "now-playing-progress-buffered"
                                                } else if props.now_playing.get() {
                                                    "progress-now-playing-buffered"
                                                } else {
                                                    "progress-buffered"
                                                })
                                                .unwrap_or(theme().muted)
                                        }),
                                )
                                .child(
                                    view()
                                        .absolute()
                                        .top_0()
                                        .bottom_0()
                                        .left_0()
                                        .w(played)
                                        .bg(move || {
                                            theme()
                                                .color(if props.mobile.get() {
                                                    "mobile-player-ink"
                                                } else if props.immersive.get() {
                                                    "now-playing-foreground"
                                                } else if props.now_playing.get() {
                                                    "progress-now-playing-played"
                                                } else {
                                                    "progress-played"
                                                })
                                                .unwrap_or(theme().primary)
                                        }),
                                ),
                        )
                        .child(when(move || props.mobile.get(), move || {
                            view().absolute().top_0().bottom_0().left(played).justify_center()
                                .pointer_events(PointerEvents::None)
                                .child(view().size(move || px(thumb())).ml(move || px(-thumb() / 2.))
                                    .rounded_full().bg(move || theme().color("mobile-player-ink").unwrap()))
                        })),
                )
                .child(when(
                    move || props.inline_times.get(),
                    move || {
                        text(move || time(props.duration.get()))
                            .test_id("seek-duration")
                            .w_9()
                            .flex_shrink_0()
                            .text_xs()
                            .text_right()
                            .text_color(muted)
                    },
                )),
        )
        .child(when(
            move || !props.inline_times.get(),
            move || {
                view()
                    .flex_row()
                    .justify_between()
                    .child(
                        text(move || time(shown_second.get() as f64))
                            .test_id("seek-time")
                            .style_with(move |s| if props.mobile.get() { s.text_size(px(theme().tokens().number("mobile-player-time-size").unwrap())) } else { s.text_xs() })
                            .text_color(muted),
                    )
                    .child(
                        text(move || time(props.duration.get()))
                            .test_id("seek-duration")
                            .style_with(move |s| if props.mobile.get() { s.text_size(px(theme().tokens().number("mobile-player-time-size").unwrap())) } else { s.text_xs() })
                            .text_color(muted),
                    )
            },
        ))
}

/// Controls whether the mobile seek bar tracks the live playback clock.
#[derive(Clone, Copy, Debug, PartialEq, Props)]
pub struct NowPlayingSeekBarProps {
    /// Pause 60Hz progress tracking while the cover page is scrolled off-screen (e.g. on lyrics).
    #[prop(default = true)]
    pub active: Prop<bool>,
}

/// Binds the mobile seek control directly to the playback clock and buffered range.
#[component]
pub fn NowPlayingSeekBar(props: NowPlayingSeekBarProps) -> impl IntoElement {
    let p = crate::presentation::get().expect("Core.open before NowPlayingSeekBar");
    let controller = p.bridge.controller.clone();
    let position = p.bridge.position;
    let buffered = p.bridge.buffered;
    let live_position = move || {
        if props.active.get() {
            position.get()
        } else {
            position.get_untracked()
        }
    };
    let live_buffered = move || {
        if props.active.get() {
            buffered.get()
        } else {
            buffered.get_untracked()
        }
    };
    seek_bar().now_playing(true).immersive(true).mobile(true)
        .position(live_position).buffered(live_buffered).duration(move || p.duration())
        .on_seek(move |seconds: &f64| crate::player_dock::send(&controller, haiku_playback::Command::Seek(*seconds)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    #[component]
    fn SeekBarPerfFixture() -> impl IntoElement {
        let mut tokens: nsh_core::element::Tokens =
            nsh_base::Theme::from_json(include_str!("../../../src/ui/theme/haiku.json"))
                .unwrap()
                .into();
        crate::player_theme::apply_into(&mut tokens, None);
        set_tokens(tokens);
        let ready = signal(false);
        let active = signal(false);
        let position = signal(10.0_f64);
        let buffered = signal(0.5_f64);
        let live_position = move || {
            if active.get() {
                position.get()
            } else {
                position.get_untracked()
            }
        };
        let live_buffered = move || {
            if active.get() {
                buffered.get()
            } else {
                buffered.get_untracked()
            }
        };
        spawn(async move {
            timer(Duration::from_millis(16)).await;
            ready.set(true);
        });
        view()
            .w(px(360.))
            .h(px(120.))
            .child(
                nsh_base::button()
                    .accessibility_label("tick-inactive")
                    .child(text("tick-inactive"))
                    .on_press(move || {
                        spawn(async move {
                            for i in 1..=20 {
                                position.set(10.0 + i as f64 * 0.016);
                                next_frame().await;
                            }
                        });
                    }),
            )
            .child(
                nsh_base::button()
                    .accessibility_label("activate-and-tick")
                    .child(text("activate-and-tick"))
                    .on_press(move || {
                        active.set(true);
                        spawn(async move {
                            for i in 1..=20 {
                                position.set(12.0 + i as f64 * 0.016);
                                next_frame().await;
                            }
                        });
                    }),
            )
            .child(when(
                move || ready.get(),
                move || {
                    seek_bar()
                        .now_playing(true)
                        .immersive(true)
                        .mobile(true)
                        .position(live_position)
                        .buffered(live_buffered)
                        .duration(240.0)
                },
            ))
    }

    #[test]
    fn seek_bar_pauses_when_inactive_and_quantizes_second_labels() {
        use nsh_core::MountItem;
        use nsh_engine::{EngineConfig, Root};
        use nsh_testing::Headless;

        let text_updates = Arc::new(Mutex::new(0_usize));
        let recording = Arc::new(Mutex::new(false));
        let tu = text_updates.clone();
        let rec = recording.clone();

        let mut app = Headless::start(EngineConfig::new(Root::of::<SeekBarPerfFixture>())).unwrap();
        app.observe(move |_, batch| {
            if !*rec.lock().unwrap() {
                return;
            }
            for item in &batch.items {
                if matches!(item, MountItem::Text { .. }) {
                    *tu.lock().unwrap() += 1;
                }
            }
        });

        app.wait_for("0:10").unwrap();
        app.wait(Duration::from_millis(40)).unwrap();

        *recording.lock().unwrap() = true;
        app.press("tick-inactive").unwrap();
        app.wait(Duration::from_millis(380)).unwrap();
        assert_eq!(
            *text_updates.lock().unwrap(),
            0,
            "off-screen cover seek bar must stay idle while lyrics tab is active"
        );

        *text_updates.lock().unwrap() = 0;
        app.press("activate-and-tick").unwrap();
        app.wait(Duration::from_millis(380)).unwrap();
        let active_updates = *text_updates.lock().unwrap();
        assert_eq!(
            active_updates, 1,
            "sub-second ticks within 12.0..12.32s should only re-render seek-time once, got {active_updates}"
        );
    }
}
