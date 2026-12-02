//! Full-width mobile artwork whose top and bottom edges dissolve into the page surface.
use base64::Engine;
use haiku_palette::{CoverTheme, RgbaColor};
use image::{ImageEncoder, Rgb, Rgb32FImage, RgbaImage, codecs::png::PngEncoder, imageops};
use nsh_base::theme;
use nsh_core::{ResizeMode, prelude::*};

#[derive(PartialEq)]
pub(crate) struct CoverEdges {
    aspect: f32,
    top: String,
    bottom: String,
}

impl CoverEdges {
    pub(crate) fn sample(pixels: &RgbaImage, theme: &CoverTheme) -> (Self, [RgbaColor; 2]) {
        let (top, sky) = edge_texture(pixels, true, theme);
        let (bottom, floor) = edge_texture(pixels, false, theme);
        (
            Self {
                aspect: pixels.width() as f32 / pixels.height() as f32,
                top,
                bottom,
            },
            [sky, floor],
        )
    }
}

// Both the texture and its placement use the short side of the displayed cover as their unit.
// A veil of the edge colour rises over the last stretch of the jacket and simply continues
// outside it. Its lightness never changes, so the join can neither glow nor darken.
const INNER_REACH: f32 = 0.24;
const OUTER_REACH: f32 = 0.35;
// Width of the column smoothing that keeps a hint of the edge's local hues in the veil.
const HUE_SPREAD: f32 = 0.2;

fn smoothstep(t: f32) -> f32 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

fn linear(v: u8) -> f32 {
    let v = f32::from(v) / 255.;
    if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
}

fn srgb(v: f32) -> f32 {
    let v = v.clamp(0., 1.);
    if v <= 0.0031308 { 12.92 * v } else { 1.055 * v.powf(1. / 2.4) - 0.055 }
}

fn oklab([r, g, b]: [f32; 3]) -> [f32; 3] {
    let l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b).cbrt();
    let m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b).cbrt();
    let s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b).cbrt();
    [
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ]
}

fn linear_from_oklab([lightness, a, b]: [f32; 3]) -> [f32; 3] {
    let l = (lightness + 0.3963377774 * a + 0.2158037573 * b).powi(3);
    let m = (lightness - 0.1055613458 * a - 0.0638541728 * b).powi(3);
    let s = (lightness - 0.0894841775 * a - 1.2914855480 * b).powi(3);
    [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ]
}

fn mix(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    std::array::from_fn(|c| a[c] + (b[c] - a[c]) * t)
}

// A fixed per-pixel offset of under one 8-bit step, so long, slow gradients upscaled on a
// large screen do not show contour bands.
fn dither(x: u32, y: u32) -> f32 {
    let mut v = x.wrapping_mul(0x9e37_79b9) ^ y.wrapping_mul(0x85eb_ca6b);
    v ^= v >> 15;
    v = v.wrapping_mul(0x2c1b_3c6d);
    v ^= v >> 12;
    (v & 0xff) as f32 / 255. - 0.5
}

/// Renders one edge's veil and returns the surface colour it settles on. Inside the jacket the
/// veil fades in at the surface's lightness, tinted by the hues just behind it; outside it is
/// opaque and its tint glides onto the surface, so its far row is exactly the page fill.
fn edge_texture(pixels: &RgbaImage, top: bool, theme: &CoverTheme) -> (String, RgbaColor) {
    const WIDTH: u32 = 192;
    const HEIGHT: u32 = 128;
    let short_side = pixels.width().min(pixels.height());
    let depth = ((short_side as f32 * INNER_REACH).round() as u32).max(1);
    let y = if top { 0 } else { pixels.height() - depth };
    let strip = imageops::crop_imm(pixels, 0, y, pixels.width(), depth);
    // One colour per column, averaged in linear light over the part of the cover the veil covers.
    let profile = imageops::resize(&*strip, WIDTH, 1, imageops::FilterType::Triangle);
    let backing = [theme.background.r, theme.background.g, theme.background.b].map(linear);
    let columns = Rgb32FImage::from_fn(WIDTH, 1, |x, _| {
        let p = profile.get_pixel(x, 0);
        let alpha = f32::from(p[3]) / 255.;
        Rgb(std::array::from_fn(|c| backing[c] + (linear(p[c]) - backing[c]) * alpha))
    });
    let mean: [f32; 3] =
        std::array::from_fn(|c| columns.pixels().map(|p| p[c]).sum::<f32>() / WIDTH as f32);
    let [r, g, b] = mean.map(|v| (srgb(v) * 255.).round() as u8);
    let surface = theme.edge_surface([r, g, b, 255]);
    let unit = short_side as f32 * WIDTH as f32 / pixels.width() as f32;
    let tints = imageops::fast_blur(&columns, unit * HUE_SPREAD);
    let settled = oklab([surface.r, surface.g, surface.b].map(linear));

    let field = RgbaImage::from_fn(WIDTH, HEIGHT, |x, y| {
        let row = if top { HEIGHT - 1 - y } else { y };
        let distance = row as f32 / (HEIGHT - 1) as f32 * (INNER_REACH + OUTER_REACH) - INNER_REACH;
        let (settle, opacity) = if distance < 0. {
            (0., smoothstep(1. + distance / INNER_REACH))
        } else {
            (smoothstep(distance / OUTER_REACH), 1.)
        };
        let local = oklab(tints.get_pixel(x, 0).0);
        let lab = [settled[0], local[1], local[2]];
        let color = linear_from_oklab(mix(lab, settled, settle));
        let noise = dither(x, y);
        let rgb: [u8; 3] = std::array::from_fn(|c| (srgb(color[c]) * 255. + noise).round().clamp(0., 255.) as u8);
        image::Rgba([rgb[0], rgb[1], rgb[2], (opacity * 255.).round() as u8])
    });
    let mut bytes = Vec::new();
    PngEncoder::new(&mut bytes)
        .write_image(&field, WIDTH, HEIGHT, image::ExtendedColorType::Rgba8)
        .expect("writing an in-memory RGBA texture");
    (
        format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ),
        surface,
    )
}

/// Space reserved by the mobile header and the shared transport.
#[derive(Clone, Copy, Debug, PartialEq, Props)]
pub struct NowPlayingArtworkProps {
    /// Bottom of the header, including the top safe area, in points.
    pub header: Prop<f32>,
    /// Space between the header and the song information, in points.
    pub available: Prop<f32>,
}

/// Displays the complete cover between seamless extensions and keeps it clear of the transport.
#[component]
pub fn NowPlayingArtwork(props: NowPlayingArtworkProps) -> impl IntoElement {
    let p = crate::presentation::get().expect("Core.open before NowPlayingArtwork");
    let (edges, artwork) = (p.edges, p.artwork);
    let bounds = signal((0_f32, 0_f32));
    let geometry = computed(move || {
        let (width, height) = bounds.get();
        let aspect = edges.with(|e| e.as_ref().map_or(1., |e| e.aspect));
        let cover_height = (width / aspect).min(props.available.get());
        let top = ((height - cover_height) * 2. / 7.).clamp(
            props.header.get(),
            props.header.get() + (props.available.get() - cover_height).max(0.),
        );
        (cover_height * aspect, cover_height, top)
    });
    view()
        .absolute()
        .inset_0()
        .flex_col()
        .items_center()
        .on_layout(move |b: &Bounds<Points>| bounds.set((b.size.width.0, b.size.height.0)))
        .child(when(
            move || edges.with(Option::is_some),
            move || {
                let edge = move |top: bool| {
                    let short_side = move || {
                        let (width, height, _) = geometry.get();
                        width.min(height)
                    };
                    image(move || {
                        edges.with(|e| {
                            e.as_ref()
                                .map(|e| if top { e.top.clone() } else { e.bottom.clone() })
                                .unwrap_or_default()
                        })
                    })
                    .absolute()
                    .w_full()
                    .top(move || {
                        let (_, height, start) = geometry.get();
                        px(if top {
                            start - short_side() * OUTER_REACH
                        } else {
                            start + height - short_side() * INNER_REACH
                        })
                    })
                    .h(move || px(short_side() * (INNER_REACH + OUTER_REACH)))
                    .object_fit(ResizeMode::Stretch)
                };
                // Solid surface beyond each texture. It slides a little under the texture,
                // whose far rows are already exactly this colour, so subpixel layout never shows a gap.
                let fill = move |top: bool| {
                    let token = if top { "mobile-player-shade-top" } else { "mobile-player-shade-bottom" };
                    let tuck = move || {
                        let (width, height, _) = geometry.get();
                        width.min(height) * (OUTER_REACH - 0.04)
                    };
                    let el = view().absolute().w_full().bg(move || theme().color(token).unwrap());
                    if top {
                        el.top_0().h(move || px((geometry.get().2 - tuck()).max(0.)))
                    } else {
                        el.bottom_0().top(move || {
                            let (_, height, start) = geometry.get();
                            px(start + height + tuck())
                        })
                    }
                };
                view()
                    .relative()
                    .h_full()
                    .w(move || px(geometry.get().0))
                    .child(fill(true))
                    .child(fill(false))
                    .child(
                        image(move || artwork.get())
                            .label("专辑封面")
                            .absolute()
                            .w_full()
                            .top(move || px(geometry.get().2))
                            .h(move || px(geometry.get().1))
                            .object_fit(ResizeMode::Contain),
                    )
                    .child(edge(true))
                    .child(edge(false))
            },
        ))
        .child(when(
            move || edges.with(Option::is_none),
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
