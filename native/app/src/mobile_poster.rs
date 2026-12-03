//! Full-width mobile artwork whose top and bottom edges dissolve into the page surface.
use base64::Engine;
use haiku_palette::{CoverTheme, RgbaColor};
use image::{ImageEncoder, Rgb, Rgb32FImage, Rgba32FImage, RgbaImage, codecs::png::PngEncoder, imageops};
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
// The cover fades into an extension of its own colours, which in turn settles on the page
// surface, so the join never has to invent a colour the cover does not already show.
const INNER_REACH: f32 = 0.24;
const OUTER_REACH: f32 = 0.35;
// The extension starts this far inside the cover on every side, so a printed frame or a hairline
// border is covered by the colours behind it instead of being repeated outward as a halo.
const EDGE_SKIP: f32 = 0.05;
// Blur radii in the same unit, horizontal first. Horizontal reaches further so lettering and
// stripes cannot survive as streaks, while the seam keeps enough vertical detail to meet the
// cover; the wider pair leaves only soft colour fields once the extension leaves the cover.
const SEAM_BLUR: [f32; 2] = [0.16, 0.06];
const FIELD_BLUR: [f32; 2] = [0.32, 0.14];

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

/// Signed distance of a texture row from the cover's edge, in the unit above: negative inside
/// the cover, positive in the extension.
fn row_distance(row: u32, height: u32, top: bool) -> f32 {
    let t = row as f32 / (height - 1) as f32;
    (if top { 1. - t } else { t }) * (INNER_REACH + OUTER_REACH) - INNER_REACH
}

/// Blurs with radii given in cover units. The image crate derives sigma from the kernel size,
/// so the radii are converted the way its own parameters are. Mirrored borders keep the blur
/// from collapsing onto the edge colours, which would leave a band down each side of the cover.
fn soften(field: &Rgb32FImage, [horizontal, vertical]: [f32; 2], texels_per_unit: f32) -> Rgb32FImage {
    let kernel = |radius: f32| (2. * ((radius * texels_per_unit - 0.8) / 0.3 + 1.) + 1.).round() as u32;
    let (columns, rows) = (kernel(horizontal), kernel(vertical));
    let (pad_x, pad_y) = ((columns - 1) / 2, (rows - 1) / 2);
    let (width, height) = field.dimensions();
    let mirror = |v: i64, size: i64| {
        let period = 2 * (size - 1);
        let folded = v.rem_euclid(period);
        (if folded < size { folded } else { period - folded }) as u32
    };
    let padded = Rgb32FImage::from_fn(width + 2 * pad_x, height + 2 * pad_y, |x, y| {
        let column = mirror(i64::from(x) - i64::from(pad_x), i64::from(width));
        let row = mirror(i64::from(y) - i64::from(pad_y), i64::from(height));
        *field.get_pixel(column, row)
    });
    let blurred = imageops::blur_advanced(
        &padded,
        imageops::GaussianBlurParameters::new_anisotropic_kernel_size(columns as f32, rows as f32),
    );
    imageops::crop_imm(&blurred, pad_x, pad_y, width, height).to_image()
}

/// Renders one edge's extension and returns the surface colour it settles on. The extension is
/// the cover's own band behind the edge, mirrored outward and blurred: at the seam it still
/// carries the cover's colours, so a bright frame dissolves into them instead of glowing, and
/// further out only smooth fields remain, so no lettering survives as a mirror image. The cover
/// fades into it from the inside and the extension fades into the page surface from the outside.
fn edge_texture(pixels: &RgbaImage, top: bool, theme: &CoverTheme) -> (String, RgbaColor) {
    const WIDTH: u32 = 96;
    const UPSCALE: u32 = 2;
    let short_side = pixels.width().min(pixels.height()) as f32;
    let texel = pixels.width() as f32 / WIDTH as f32;
    // Square texels keep the blur radii meaningful in both directions.
    let height = ((short_side * (INNER_REACH + OUTER_REACH)) / texel).round().max(2.) as u32;
    let skip = (short_side * EDGE_SKIP).round() as u32;
    let depth = ((short_side * INNER_REACH).round() as u32 - skip).max(1);
    let y = if top { skip } else { pixels.height() - skip - depth };
    let side = (pixels.width() as f32 * EDGE_SKIP).round() as u32;
    let band = imageops::resize(
        &*imageops::crop_imm(pixels, side, y, pixels.width() - 2 * side, depth),
        WIDTH,
        ((depth as f32 / texel).round() as u32).max(1),
        imageops::FilterType::Triangle,
    );
    let backing = [theme.background.r, theme.background.g, theme.background.b].map(linear);
    let over_backing = |p: &image::Rgba<u8>| {
        let alpha = f32::from(p[3]) / 255.;
        std::array::from_fn(|c| backing[c] + (linear(p[c]) - backing[c]) * alpha)
    };
    // Folding the outward distances back into the band keeps the extension inside the colours
    // the cover shows near this edge.
    let mirrored = Rgb32FImage::from_fn(WIDTH, height, |x, row| {
        let mut reach = row_distance(row, height, top).abs() + EDGE_SKIP;
        while reach > INNER_REACH {
            reach = 2. * INNER_REACH - reach;
        }
        let span = (reach.max(EDGE_SKIP) - EDGE_SKIP) / (INNER_REACH - EDGE_SKIP);
        let index = (span * (band.height() - 1) as f32).round() as u32;
        let source = if top { index } else { band.height() - 1 - index };
        Rgb(over_backing(band.get_pixel(x, source)))
    });
    let texels_per_unit = short_side / texel;
    let seam = soften(&mirrored, SEAM_BLUR, texels_per_unit);
    let field = soften(&mirrored, FIELD_BLUR, texels_per_unit);
    let pixels_count = (band.width() * band.height()) as f32;
    let mean: [f32; 3] = std::array::from_fn(|c| {
        band.pixels().map(|p| over_backing(p)[c]).sum::<f32>() / pixels_count
    });
    let [r, g, b] = mean.map(|v| (srgb(v) * 255.).round() as u8);
    let surface = theme.edge_surface([r, g, b, 255]);
    let settled = oklab([surface.r, surface.g, surface.b].map(linear));

    let blended = Rgba32FImage::from_fn(WIDTH, height, |x, row| {
        let distance = row_distance(row, height, top);
        let (settle, opacity) = if distance < 0. {
            (0., smoothstep(1. + distance / INNER_REACH))
        } else {
            (smoothstep(distance / OUTER_REACH), 1.)
        };
        // Mirrored detail must not survive as readable lettering: the blur reaches its full
        // radius halfway out, well before the extension hands over to the page surface.
        let spread = smoothstep(distance / (OUTER_REACH * 0.5));
        let local = mix(oklab(seam.get_pixel(x, row).0), oklab(field.get_pixel(x, row).0), spread);
        let color = linear_from_oklab(mix(local, settled, settle));
        image::Rgba([color[0], color[1], color[2], opacity])
    });
    // Upsampling before quantizing keeps the 8-bit steps of a stretched texture from reading
    // as bands across the page.
    let smooth = imageops::resize(&blended, WIDTH * UPSCALE, height * UPSCALE, imageops::FilterType::Triangle);
    let texture = RgbaImage::from_fn(smooth.width(), smooth.height(), |x, y| {
        let p = smooth.get_pixel(x, y).0;
        let noise = dither(x, y);
        let rgb: [u8; 3] = std::array::from_fn(|c| (srgb(p[c]) * 255. + noise).round().clamp(0., 255.) as u8);
        image::Rgba([rgb[0], rgb[1], rgb[2], (p[3] * 255.).round().clamp(0., 255.) as u8])
    });
    let mut bytes = Vec::new();
    PngEncoder::new(&mut bytes)
        .write_image(&texture, texture.width(), texture.height(), image::ExtendedColorType::Rgba8)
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
