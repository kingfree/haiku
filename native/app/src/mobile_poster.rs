//! The page's vertical colour ramp behind the cover, and the cover that dissolves into it.
//!
//! The ramp has no horizontal structure: each outer segment eases with zero derivative at the
//! cover's fade boundary, and the backdrop holds each edge's exact colour across that edge's
//! smootherstep dissolve zone so the cover melts into the page without sharp seams or light bands.
use base64::Engine;
use haiku_palette::{CoverRamp, RgbaColor, ease_bottom, ease_smooth, ease_top, mix};
use image::{ImageEncoder, RgbaImage, codecs::png::PngEncoder};
use nsh_base::theme;
use nsh_core::prelude::*;
use std::sync::Arc;

/// Rows per segment texture. Stretched over a segment, a 512-row ramp moves less than one 8-bit
/// step per texel, and triangular per-row dither prevents contour banding on OLED screens.
const TEXTURE_ROWS: u32 = 512;
/// Columns per texture. Every column of a row holds the same value, so stretching to the page
/// width cannot turn the dither into vertical stripes.
const TEXTURE_COLUMNS: u32 = 4;
/// Top and bottom dissolve fractions of the cover height.
const TOP_FADE: f32 = 0.20;
const BOTTOM_FADE: f32 = 0.28;

/// The page's ramp as textures, stretched around the cover.
#[derive(PartialEq)]
pub(crate) struct CoverTextures {
    pub(crate) aspect: f32,
    /// Page top to the cover's top edge (zero-slope arrival at `cover_top`).
    pub(crate) top: String,
    /// Smooth backing behind the opaque center of the cover.
    pub(crate) middle: String,
    /// The cover's bottom edge to the page bottom (zero-slope departure from `cover_bottom`).
    pub(crate) bottom: String,
    /// Full-height atmospheric wash for the lyrics page.
    pub(crate) lyrics: String,
    /// Exact edge stops held behind the cover's top/bottom dissolve zones.
    pub(crate) cover_top: RgbaColor,
    pub(crate) cover_bottom: RgbaColor,
    /// Endpoints of the full-height linear OKLab wash on the lyrics page.
    pub(crate) lyrics_top: RgbaColor,
    pub(crate) lyrics_bottom: RgbaColor,
}

impl CoverTextures {
    pub(crate) fn sample(pixels: &RgbaImage, ramp: &CoverRamp) -> Self {
        let (lyrics_top, lyrics_bottom) = ramp.lyrics_stops();
        Self {
            aspect: pixels.width() as f32 / pixels.height() as f32,
            top: ramp_texture(ramp.top, ramp.cover_top, ease_top),
            middle: ramp_texture(ramp.cover_top, ramp.cover_bottom, ease_smooth),
            bottom: ramp_texture(ramp.cover_bottom, ramp.bottom, ease_bottom),
            // Pure perceptual OKLab linear progression gives the softest full-screen lyrics wash.
            lyrics: ramp_texture(lyrics_top, lyrics_bottom, |t| t),
            cover_top: ramp.cover_top,
            cover_bottom: ramp.cover_bottom,
            lyrics_top,
            lyrics_bottom,
        }
    }
}

/// An eased OKLab ramp between two colours as a TPDF-dithered data URL.
fn ramp_texture(from: RgbaColor, to: RgbaColor, ease: fn(f64) -> f64) -> String {
    let texture = RgbaImage::from_fn(TEXTURE_COLUMNS, TEXTURE_ROWS, |_, row| {
        let t = ease(f64::from(row) / f64::from(TEXTURE_ROWS - 1));
        let color = mix(from, to, t);
        // Zero dither at exact boundary rows so stitched plateaus match bit-for-bit.
        let noise = if row == 0 || row == TEXTURE_ROWS - 1 {
            0.0
        } else {
            tpdf_dither(row)
        };
        image::Rgba([
            (f32::from(color.r) + noise).round().clamp(0., 255.) as u8,
            (f32::from(color.g) + noise).round().clamp(0., 255.) as u8,
            (f32::from(color.b) + noise).round().clamp(0., 255.) as u8,
            255,
        ])
    });
    let mut bytes = Vec::new();
    PngEncoder::new(&mut bytes)
        .write_image(
            &texture,
            texture.width(),
            texture.height(),
            image::ExtendedColorType::Rgba8,
        )
        .expect("writing an in-memory RGBA texture");
    format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

fn hash_unit(mut v: u32) -> f32 {
    v ^= v >> 15;
    v = v.wrapping_mul(0x2c1b_3c6d);
    v ^= v >> 12;
    v = v.wrapping_mul(0x297a_2d39);
    v ^= v >> 15;
    (v & 0xffff) as f32 / 65535.0
}

// Triangular-PDF per-row dither in [-0.75, 0.75] eliminates 8-bit contour steps without grain.
fn tpdf_dither(row: u32) -> f32 {
    let a = hash_unit(row.wrapping_mul(0x9e37_79b9));
    let b = hash_unit(row.wrapping_mul(0x85eb_ca6b) ^ 0x5bf0_3635);
    (a - b) * 0.75
}

/// C2-continuous quintic smootherstep (`6u^5 - 15u^4 + 10u^3`): both first and second
/// derivatives vanish at 0 and 1, eliminating sharp edges and Mach-band halos on the cover mask.
fn smootherstep(u: f32) -> f32 {
    let u = u.clamp(0.0, 1.0);
    u * u * u * (u * (u * 6.0 - 15.0) + 10.0)
}

fn cover_dissolve_mask() -> Vec<ColorStop> {
    const SAMPLES: usize = 8;
    let mut stops = Vec::with_capacity((SAMPLES + 1) * 2);
    let stop = |pos: f32, alpha: f32| {
        ColorStop::from((
            Hsla::from(Rgba {
                r: 0.0,
                g: 0.0,
                b: 0.0,
                a: alpha,
            }),
            percentage(pos),
        ))
    };
    for i in 0..=SAMPLES {
        let u = i as f32 / SAMPLES as f32;
        stops.push(stop(u * TOP_FADE, smootherstep(u)));
    }
    let bot_start = 1.0 - BOTTOM_FADE;
    for i in 0..=SAMPLES {
        let u = i as f32 / SAMPLES as f32;
        stops.push(stop(bot_start + u * BOTTOM_FADE, smootherstep(1.0 - u)));
    }
    stops
}

fn adaptive(color: RgbaColor, alpha: f32) -> AdaptiveColor {
    AdaptiveColor::from(Hsla::from(Rgba {
        r: f32::from(color.r) / 255.0,
        g: f32::from(color.g) / 255.0,
        b: f32::from(color.b) / 255.0,
        a: alpha,
    }))
}

/// The cover's height and the top of its box inside the page.
fn cover_box(page: (f32, f32), aspect: f32, header: f32, available: f32) -> (f32, f32) {
    let (width, height) = page;
    let cover_height = (width / aspect).min(available);
    let top = ((height - cover_height) * 2. / 7.)
        .clamp(header, header + (available - cover_height).max(0.));
    (cover_height, top)
}

/// Space reserved by the mobile header and the shared transport.
#[derive(Clone, Copy, Debug, PartialEq, Props)]
pub struct NowPlayingArtworkProps {
    /// Bottom of the header, including the top safe area, in points.
    pub header: Prop<f32>,
    /// Space between the header and the song information, in points.
    pub available: Prop<f32>,
}

/// Space reserved by the mobile header and the shared transport.
#[derive(Clone, Copy, Debug, PartialEq, Props)]
pub struct NowPlayingBackdropProps {
    /// Bottom of the header, including the top safe area, in points.
    pub header: Prop<f32>,
    /// Space between the header and the song information, in points.
    pub available: Prop<f32>,
    /// The lyrics page, which has no cover to anchor to.
    pub lyrics: Prop<bool>,
}

/// The page's ramp, anchored to the cover's edges.
#[component]
pub fn NowPlayingBackdrop(props: NowPlayingBackdropProps) -> impl IntoElement {
    let textures = crate::presentation::get()
        .expect("Core.open before NowPlayingBackdrop")
        .textures;
    let bounds = signal((0_f32, 0_f32));
    let geometry = computed(move || {
        let (width, height) = bounds.get();
        let aspect = textures.with(|t| t.as_ref().map_or(1., |t| t.aspect));
        cover_box((width, height), aspect, props.header.get(), props.available.get())
    });
    view()
        .absolute()
        .inset_0()
        .on_layout(move |b: &Bounds<Points>| bounds.set((b.size.width.0, b.size.height.0)))
        .child(when(
            move || textures.with(Option::is_none),
            move || {
                view()
                    .absolute()
                    .inset_0()
                    .bg_linear_to_b()
                    .gradient_from(move || {
                        theme()
                            .color(if props.lyrics.get() {
                                "mobile-player-lyric-surface"
                            } else {
                                "mobile-player-shade-top"
                            })
                            .unwrap()
                    })
                    .gradient_to(move || {
                        theme()
                            .color(if props.lyrics.get() {
                                "mobile-player-lyric-surface"
                            } else {
                                "mobile-player-shade-bottom"
                            })
                            .unwrap()
                    })
            },
        ))
        .child(when(
            move || textures.with(Option::is_some),
            move || {
                let strip = move |pick: fn(&Arc<CoverTextures>) -> &String| {
                    image(move || textures.with(|t| t.as_ref().map(pick).cloned().unwrap_or_default()))
                        .absolute()
                        .w_full()
                        .object_fit(ResizeMode::Stretch)
                };
                if props.lyrics.get() {
                    // One cohesive full-height atmospheric gradient rooted in the cover's deep
                    // palette so header, song info, lyrics and controls share one calm surface.
                    view()
                        .absolute()
                        .inset_0()
                        .child(strip(|t| &t.lyrics).inset_0())
                } else {
                    // Hold `cover_top` flat behind the cover's top dissolve zone and `cover_bottom`
                    // flat behind its bottom dissolve zone so opposite edge colours never bleed
                    // through the semi-transparent feathers; outer strips meet them with zero slope.
                    let cover_top_color = move || {
                        textures.with(|t| {
                            t.as_ref()
                                .map_or(RgbaColor::new(0, 0, 0, 255), |t| t.cover_top)
                        })
                    };
                    let cover_bottom_color = move || {
                        textures.with(|t| {
                            t.as_ref()
                                .map_or(RgbaColor::new(0, 0, 0, 255), |t| t.cover_bottom)
                        })
                    };
                    view()
                        .absolute()
                        .inset_0()
                        .child(
                            strip(|t| &t.top)
                                .top_0()
                                .h(move || px(geometry.get().1 + 1.)),
                        )
                        .child(
                            view()
                                .absolute()
                                .w_full()
                                .top(move || px(geometry.get().1))
                                .h(move || px(geometry.get().0 * TOP_FADE + 1.))
                                .bg(move || adaptive(cover_top_color(), 1.)),
                        )
                        .child(
                            strip(|t| &t.middle)
                                .top(move || px(geometry.get().1 + geometry.get().0 * TOP_FADE))
                                .h(move || {
                                    px((geometry.get().0 * (1.0 - TOP_FADE - BOTTOM_FADE) + 1.)
                                        .max(0.))
                                }),
                        )
                        .child(
                            view()
                                .absolute()
                                .w_full()
                                .top(move || {
                                    px(geometry.get().1 + geometry.get().0 * (1.0 - BOTTOM_FADE))
                                })
                                .h(move || px(geometry.get().0 * BOTTOM_FADE + 1.))
                                .bg(move || adaptive(cover_bottom_color(), 1.)),
                        )
                        .child(
                            strip(|t| &t.bottom)
                                .top(move || px(geometry.get().1 + geometry.get().0))
                                .bottom_0(),
                        )
                }
            },
        ))
}

/// Displays the cover dissolved along C2-smooth vertical edges into the backdrop ramp.
#[component]
pub fn NowPlayingArtwork(props: NowPlayingArtworkProps) -> impl IntoElement {
    let p = crate::presentation::get().expect("Core.open before NowPlayingArtwork");
    let (textures, artwork) = (p.textures, p.artwork);
    let bounds = signal((0_f32, 0_f32));
    let geometry = computed(move || {
        let (width, height) = bounds.get();
        let aspect = textures.with(|t| t.as_ref().map_or(1., |t| t.aspect));
        cover_box((width, height), aspect, props.header.get(), props.available.get())
    });
    view()
        .absolute()
        .inset_0()
        .flex_col()
        .items_center()
        .on_layout(move |b: &Bounds<Points>| bounds.set((b.size.width.0, b.size.height.0)))
        .child(when(
            move || textures.with(Option::is_some),
            move || {
                // `MaskImage` is a View-only style property in NSH, so the dissolve mask wraps the
                // cover image in a dedicated container view rather than attaching to `image(...)`.
                view()
                    .absolute()
                    .w_full()
                    .top(move || px(geometry.get().1))
                    .h(move || px(geometry.get().0))
                    .overflow_hidden()
                    .mask_linear(deg(180.0), cover_dissolve_mask())
                    .child(
                        image(move || artwork.get())
                            .label("专辑封面")
                            .size_full()
                            .object_fit(ResizeMode::Cover),
                    )
            },
        ))
        .child(when(
            move || textures.with(Option::is_none),
            move || {
                view()
                    .absolute()
                    .top(move || px(props.header.get()))
                    .w_full()
                    .h(move || px(props.available.get()))
                    .items_center()
                    .justify_center()
                    .child(
                        image("asset:/ui/icons/music-double-note.svg")
                            .size(px(44.))
                            .tint_color(|| theme().color("mobile-player-secondary").unwrap()),
                    )
            },
        ))
}
