//! Cover-derived Material You tones using the Rust port of Google's Material Color Utilities.
use material_colors::{
    color::Rgb,
    hct::Hct,
    palette::TonalPalette,
    quantize::{Quantizer, QuantizerCelebi},
    score::Score,
};
use serde::Serialize;
use std::ops::Range;
use std::path::Path;

const SAMPLE_SIDE: u32 = 128;
const MIN_ALPHA: u8 = 125;
const TONES: [i32; 5] = [30, 50, 70, 85, 95];
const FALLBACK_SOURCE: Rgb = Rgb::new(115, 160, 177);

#[derive(Clone, Debug, Serialize)]
pub struct Color {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub hex: String,
}
impl Color {
    fn rgb(rgb: Rgb) -> Self {
        Self {
            r: rgb.red,
            g: rgb.green,
            b: rgb.blue,
            hex: format!("#{:02x}{:02x}{:02x}", rgb.red, rgb.green, rgb.blue),
        }
    }
}

/// Straight-alpha RGBA color for cover-derived player presentation tokens.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct RgbaColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
}

impl RgbaColor {
    pub const fn new(r: u8, g: u8, b: u8, a: u8) -> Self {
        Self { r, g, b, a }
    }

    fn from_hct(hue: f64, chroma: f64, tone: f64, alpha: f64) -> Self {
        let rgb = Rgb::from(Hct::from(hue, chroma.max(0.0), tone.clamp(0.0, 100.0)));
        Self {
            r: rgb.red,
            g: rgb.green,
            b: rgb.blue,
            a: (alpha.clamp(0.0, 1.0) * 255.0).round() as u8,
        }
    }
}

/// Adaptive Now Playing color roles derived from a cover's visual dominant color.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct CoverTheme {
    pub is_light: bool,
    /// Representative chromatic seed extracted from the cover's dominant cluster.
    pub seed: RgbaColor,
    pub background: RgbaColor,
    pub shade_top: RgbaColor,
    pub shade_bottom: RgbaColor,
    pub foreground: RgbaColor,
    pub muted: RgbaColor,
    pub surface: RgbaColor,
    pub lyric_active: RgbaColor,
    pub lyric_inactive: RgbaColor,
    pub progress_track: RgbaColor,
    pub progress_buffered: RgbaColor,
}

fn relative_luminance(r: u8, g: u8, b: u8) -> f64 {
    let linear = |c: u8| {
        let v = f64::from(c) / 255.0;
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

fn composite_over(fg: RgbaColor, bg: RgbaColor) -> (u8, u8, u8) {
    let a = f64::from(fg.a) / 255.0;
    let mix = |f: u8, b: u8| (f64::from(f) * a + f64::from(b) * (1.0 - a)).round().clamp(0.0, 255.0) as u8;
    (mix(fg.r, bg.r), mix(fg.g, bg.g), mix(fg.b, bg.b))
}

fn contrast_ratio(fg: RgbaColor, bg: RgbaColor) -> f64 {
    let (r, g, b) = composite_over(fg, bg);
    let l1 = relative_luminance(r, g, b);
    let l2 = relative_luminance(bg.r, bg.g, bg.b);
    let (hi, lo) = if l1 >= l2 { (l1, l2) } else { (l2, l1) };
    (hi + 0.05) / (lo + 0.05)
}

fn with_min_contrast_capped(
    hue: f64,
    chroma: f64,
    tone: f64,
    base_alpha: f64,
    min_contrast: f64,
    max_alpha: f64,
    bg: RgbaColor,
) -> RgbaColor {
    let base = RgbaColor::from_hct(hue, chroma, tone, 1.0);
    let cap = max_alpha.clamp(base_alpha, 1.0);
    let mut alpha = base_alpha.clamp(0.0, 1.0);
    while alpha < cap {
        let candidate = RgbaColor {
            a: (alpha * 255.0).round() as u8,
            ..base
        };
        if contrast_ratio(candidate, bg) >= min_contrast {
            return candidate;
        }
        alpha = (alpha + 0.04).min(cap);
    }
    RgbaColor {
        a: (alpha * 255.0).round() as u8,
        ..base
    }
}

/// Derives cover-tinted HCT `(tone, chroma)` parameters for the paired light `surface` (replacing
/// pure white) and deep `primary` (replacing pure black) roles. Truly neutral/grayscale covers stay
/// neutral instead of inventing hue; yellow-olive hues stay restrained so they never turn muddy.
fn tonal_ink_params(hue: f64, chroma: f64) -> ((f64, f64), (f64, f64)) {
    let olive_band = (74.0..=118.0).contains(&hue);
    let neutral = chroma < 6.0;
    let surface = if neutral {
        let c = (chroma * 0.35).min(2.0);
        (93.0, c)
    } else {
        let c = if olive_band {
            (chroma * 0.42).clamp(11.0, 19.0)
        } else {
            (chroma * 0.56).clamp(16.0, 26.0)
        };
        // Tone 90.5 leaves room inside the sRGB gamut for red/amber hues to stay visibly tinted
        // instead of clipping back toward white, while keeping > 9:1 contrast on dark backdrops.
        (90.5, c)
    };
    let primary = if neutral {
        let c = (chroma * 0.45).min(2.5);
        (18.0, c)
    } else if olive_band {
        let c = (chroma * 0.72).clamp(18.0, 30.0);
        (23.0, c)
    } else {
        let c = (chroma * 0.90).clamp(28.0, 48.0);
        (26.0, c)
    };
    (surface, primary)
}

/// Steps `tone` outward toward higher contrast only when a mid-tone backdrop prevents the default
/// tonal `surface`/`primary` from clearing `min_contrast`.
fn ensure_opaque_contrast(
    hue: f64,
    chroma: f64,
    mut tone: f64,
    is_light: bool,
    min_contrast: f64,
    surfaces: &[RgbaColor],
) -> (f64, RgbaColor) {
    let worst = |t: f64| {
        let c = RgbaColor::from_hct(hue, chroma, t, 1.0);
        surfaces
            .iter()
            .map(|s| contrast_ratio(c, *s))
            .fold(f64::MAX, f64::min)
    };
    while worst(tone) < min_contrast {
        let next = if is_light {
            (tone + 2.0).min(98.5)
        } else {
            (tone - 2.0).max(10.0)
        };
        if (next - tone).abs() < 1e-3 {
            break;
        }
        tone = next;
    }
    (tone, RgbaColor::from_hct(hue, chroma, tone, 1.0))
}

fn hue_distance(a: f64, b: f64) -> f64 {
    let d = (a - b).abs() % 360.0;
    d.min(360.0 - d)
}

/// Build an adaptive light/dark cover theme from a dominant HCT color and the cover's average tone.
fn build_cover_theme(hue: f64, chroma: f64, dominant_tone: f64, average_tone: f64) -> CoverTheme {
    let is_light = if dominant_tone >= 66.0 {
        true
    } else if dominant_tone < 46.0 {
        false
    } else {
        // In the mid-tone band, follow the cover's overall mood so light covers stay airy
        // and dark covers stay rich while guaranteeing strong foreground contrast.
        (dominant_tone * 0.6 + average_tone * 0.4) >= 56.0
    };

    let (bg_tone, bg_chroma) = if is_light {
        let tone = if dominant_tone >= 66.0 {
            dominant_tone.clamp(80.0, 94.0)
        } else {
            (dominant_tone + 18.0).clamp(78.0, 88.0)
        };
        (tone, chroma.min(34.0))
    } else {
        let tone = if dominant_tone < 46.0 {
            dominant_tone.clamp(14.0, 34.0)
        } else {
            (dominant_tone - 18.0).clamp(20.0, 34.0)
        };
        (tone, chroma.min(44.0))
    };

    let seed = RgbaColor::from_hct(hue, chroma, dominant_tone.clamp(15.0, 85.0), 1.0);
    let background = RgbaColor::from_hct(hue, bg_chroma, bg_tone, 1.0);
    let ((surface_tone, surface_chroma), (primary_tone, primary_chroma)) =
        tonal_ink_params(hue, chroma.max(bg_chroma));

    if is_light {
        let shade_top = RgbaColor::from_hct(hue, bg_chroma * 0.55, (bg_tone + 6.0).min(99.0), 0.22);
        let shade_bottom =
            RgbaColor::from_hct(hue, (bg_chroma * 1.05).min(38.0), (bg_tone - 12.0).max(64.0), 0.18);
        let (fg_tone, foreground) =
            ensure_opaque_contrast(hue, primary_chroma, primary_tone, false, 4.6, &[background]);
        let muted = with_min_contrast_capped(hue, primary_chroma, fg_tone, 0.64, 4.5, 0.86, background);
        let surface = RgbaColor::from_hct(hue, primary_chroma, fg_tone, 0.08);
        let lyric_active =
            RgbaColor::from_hct(hue, primary_chroma, (fg_tone - 2.0).max(14.0), 1.0);
        let lyric_inactive =
            with_min_contrast_capped(hue, primary_chroma, fg_tone, 0.54, 3.2, 0.72, background);
        let progress_track = RgbaColor::from_hct(hue, primary_chroma, fg_tone, 0.16);
        let progress_buffered = RgbaColor::from_hct(hue, primary_chroma, fg_tone, 0.38);
        CoverTheme {
            is_light,
            seed,
            background,
            shade_top,
            shade_bottom,
            foreground,
            muted,
            surface,
            lyric_active,
            lyric_inactive,
            progress_track,
            progress_buffered,
        }
    } else {
        let shade_top =
            RgbaColor::from_hct(hue, (bg_chroma * 0.9).min(42.0), (bg_tone + 14.0).min(48.0), 0.14);
        let shade_bottom = RgbaColor::from_hct(hue, bg_chroma * 0.85, (bg_tone - 10.0).max(4.0), 0.28);
        let (fg_tone, foreground) =
            ensure_opaque_contrast(hue, surface_chroma, surface_tone, true, 4.6, &[background]);
        let muted = with_min_contrast_capped(hue, surface_chroma, fg_tone, 0.66, 4.5, 0.86, background);
        let surface = RgbaColor::from_hct(hue, surface_chroma, fg_tone, 0.12);
        let lyric_active =
            RgbaColor::from_hct(hue, surface_chroma, (fg_tone + 1.5).min(96.0), 1.0);
        let lyric_inactive =
            with_min_contrast_capped(hue, surface_chroma, fg_tone, 0.54, 3.2, 0.72, background);
        let progress_track = RgbaColor::from_hct(hue, surface_chroma, fg_tone, 0.16);
        let progress_buffered = RgbaColor::from_hct(hue, surface_chroma, fg_tone, 0.38);
        CoverTheme {
            is_light,
            seed,
            background,
            shade_top,
            shade_bottom,
            foreground,
            muted,
            surface,
            lyric_active,
            lyric_inactive,
            progress_track,
            progress_buffered,
        }
    }
}

/// Derive a complete cover theme from a single representative RGB color.
pub fn cover_theme_from_rgb(r: u8, g: u8, b: u8) -> CoverTheme {
    let hct = Hct::new(Rgb::new(r, g, b));
    build_cover_theme(hct.get_hue(), hct.get_chroma(), hct.get_tone(), hct.get_tone())
}

/// Extract the visual dominant color and adaptive light/dark presentation theme from RGBA pixels.
pub fn extract_cover_theme_rgba(
    width: u32,
    height: u32,
    pixels: &[u8],
) -> Result<CoverTheme, String> {
    Ok(match dominant_rgba(width, height, pixels)? {
        Some(d) => build_cover_theme(d.hue, d.chroma, d.tone, d.average_tone),
        None => cover_theme_from_rgb(20, 22, 25),
    })
}

// The page's vertical colour story. Each inner stop is the robust OKLab edge colour sampled from
// the cover's actual dissolve band, so the artwork melts directly into its own edges with no seam
// or colour halo; the outer stops gently extend toward an airy top and a grounded deep bottom.
const EDGE_SKIP_Y: f64 = 0.02;
const EDGE_SKIP_X: f64 = 0.04;
const TOP_EDGE_BAND: f64 = 0.12;
const BOTTOM_EDGE_BAND: f64 = 0.14;
const PALE_LIGHTNESS: f64 = 0.93;
const DEEP_LIGHTNESS: f64 = 0.20;

fn linear(v: u8) -> f64 {
    let v = f64::from(v) / 255.0;
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

fn encoded(v: f64) -> u8 {
    let v = v.clamp(0.0, 1.0);
    let s = if v <= 0.0031308 { 12.92 * v } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 };
    (s * 255.0).round() as u8
}

fn oklab([r, g, b]: [f64; 3]) -> [f64; 3] {
    let l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b).cbrt();
    let m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b).cbrt();
    let s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b).cbrt();
    [
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ]
}

fn linear_from_oklab([lightness, a, b]: [f64; 3]) -> [f64; 3] {
    let l = (lightness + 0.3963377774 * a + 0.2158037573 * b).powi(3);
    let m = (lightness - 0.1055613458 * a - 0.0638541728 * b).powi(3);
    let s = (lightness - 0.0894841775 * a - 1.2914855480 * b).powi(3);
    [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ]
}

fn in_srgb_gamut([r, g, b]: [f64; 3]) -> bool {
    (0.0..=1.0).contains(&r) && (0.0..=1.0).contains(&g) && (0.0..=1.0).contains(&b)
}

fn oklab_of(color: RgbaColor) -> [f64; 3] {
    oklab([color.r, color.g, color.b].map(linear))
}

/// Convert OKLab to sRGB with soft chroma gamut projection so hue never shifts into colour bands.
fn from_oklab([l, a, b]: [f64; 3]) -> RgbaColor {
    let l = l.clamp(0.0, 1.0);
    let mut rgb = linear_from_oklab([l, a, b]);
    if !in_srgb_gamut(rgb) {
        let (mut lo, mut hi) = (0.0, 1.0);
        for _ in 0..16 {
            let mid = (lo + hi) * 0.5;
            if in_srgb_gamut(linear_from_oklab([l, a * mid, b * mid])) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        rgb = linear_from_oklab([l, a * lo, b * lo]);
    }
    let [r, g, b] = rgb.map(encoded);
    RgbaColor::new(r, g, b, 255)
}

/// A colour's OKLCH components: lightness, chroma and hue in degrees.
fn oklch(color: RgbaColor) -> (f64, f64, f64) {
    let [lightness, a, b] = oklab_of(color);
    (lightness, a.hypot(b), b.atan2(a).to_degrees().rem_euclid(360.0))
}

fn from_oklch(lightness: f64, chroma: f64, hue: f64) -> RgbaColor {
    let (sin, cos) = hue.to_radians().sin_cos();
    from_oklab([lightness, chroma * cos, chroma * sin])
}

/// Ease-out curve for the upper ramp segment (`top -> cover_top`): arrives with zero slope at the
/// cover's top edge (`f'(1) = 0`) so no Mach-band crease appears where the artwork begins.
pub fn ease_top(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    (t * std::f64::consts::FRAC_PI_2).sin()
}

/// C1 smoothstep curve for middle and lyrics transition segments: zero slope at both ends.
pub fn ease_smooth(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// C1 curve for the lower ramp segment (`cover_bottom -> bottom`): departs with zero slope at the
/// cover's bottom dissolve (`f'(0) = 0`) and settles early enough that controls sit on a clean base.
pub fn ease_bottom(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    let u = t * (2.0 - t);
    u * u
}

/// The colour `t` of the way from `from` to `to`, interpolated in OKLab so a long step from pale
/// to near-black grades evenly instead of staying light and then dropping off a cliff.
pub fn mix(from: RgbaColor, to: RgbaColor, t: f64) -> RgbaColor {
    let (a, b) = (oklab_of(from), oklab_of(to));
    let t = t.clamp(0.0, 1.0);
    from_oklab(std::array::from_fn(|c| a[c] + (b[c] - a[c]) * t))
}

/// Overall cover chromaticity and hue in OKLab, weighted slightly toward chromatic pixels so
/// near-neutral edges can borrow a subtle harmonious tint without amplifying gray-noise hue.
fn cover_accent_oklab(pixels: &[u8], width: u32, height: u32) -> (f64, f64) {
    let step = (((u64::from(width) * u64::from(height)) / 16384).max(1) as f64)
        .sqrt()
        .ceil() as usize;
    let step = step.max(1);
    let (mut sum_a, mut sum_b, mut sum_w, mut chroma_sum, mut count) = (0.0, 0.0, 0.0, 0.0, 0u64);
    for y in (0..height as usize).step_by(step) {
        for x in (0..width as usize).step_by(step) {
            let pixel = &pixels[(y * width as usize + x) * 4..][..4];
            if pixel[3] >= MIN_ALPHA {
                let [_, a, b] = oklab([linear(pixel[0]), linear(pixel[1]), linear(pixel[2])]);
                let c = a.hypot(b);
                let w = 0.1 + c * 6.0;
                sum_a += a * w;
                sum_b += b * w;
                sum_w += w;
                chroma_sum += c;
                count += 1;
            }
        }
    }
    if count == 0 || sum_w == 0.0 {
        return (0.0, 0.0);
    }
    let avg_chroma = chroma_sum / count as f64;
    let hue = (sum_b / sum_w).atan2(sum_a / sum_w).to_degrees().rem_euclid(360.0);
    (avg_chroma, hue)
}

/// Robust OKLab edge colour for a horizontal band of the cover.
///
/// Unlike independent R/G/B channel medians (which can invent non-existent hues on split edges),
/// two-pass Huber-reweighted OKLab averaging always produces a natural colour from the edge while
/// rejecting isolated logos, watermarks, and text lines.
fn edge_oklab(
    pixels: &[u8],
    width: u32,
    columns: Range<u32>,
    rows: Range<u32>,
    outer_is_start: bool,
) -> Option<[f64; 3]> {
    let row_count = rows.end.saturating_sub(rows.start);
    let col_count = columns.end.saturating_sub(columns.start);
    if row_count == 0 || col_count == 0 {
        return None;
    }
    let step_x = (col_count / 96).max(1) as usize;
    let step_y = (row_count / 32).max(1) as usize;
    let mut samples: Vec<([f64; 3], f64)> = Vec::new();
    let denom_y = (row_count.saturating_sub(1)).max(1) as f64;
    for y in (rows.start..rows.end).step_by(step_y) {
        let t = if outer_is_start {
            f64::from(y - rows.start) / denom_y
        } else {
            f64::from(rows.end - 1 - y) / denom_y
        };
        // Weight pixels closer to the dissolve edge heavier so the seam matches the fade-out zone.
        let row_w = 1.0 - 0.55 * t;
        for x in (columns.start..columns.end).step_by(step_x) {
            let pixel = &pixels[((y * width + x) * 4) as usize..][..4];
            if pixel[3] >= MIN_ALPHA {
                let lab = oklab([linear(pixel[0]), linear(pixel[1]), linear(pixel[2])]);
                samples.push((lab, row_w));
            }
        }
    }
    if samples.is_empty() {
        return None;
    }
    let mut mean = [0.0; 3];
    let mut total_w = 0.0;
    for &(lab, w) in &samples {
        for c in 0..3 {
            mean[c] += lab[c] * w;
        }
        total_w += w;
    }
    for c in 0..3 {
        mean[c] /= total_w;
    }
    // Second pass: down-weight high-contrast outliers (text/logos/borders) in OKLab distance.
    let mut robust = [0.0; 3];
    let mut robust_w = 0.0;
    for &(lab, w) in &samples {
        let d2 = (lab[0] - mean[0]).powi(2)
            + (lab[1] - mean[1]).powi(2)
            + (lab[2] - mean[2]).powi(2);
        let rw = w / (1.0 + d2 / (0.14 * 0.14));
        for c in 0..3 {
            robust[c] += lab[c] * rw;
        }
        robust_w += rw;
    }
    if robust_w <= 0.0 {
        return Some(mean);
    }
    Some(robust.map(|v| v / robust_w))
}

/// The cover's vertical colour story: four stops from the top of the page to the bottom.
/// Interpolated between them the ramp has no horizontal structure at all, so nothing of the
/// artwork survives as a streak.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct CoverRamp {
    /// A pale tint of the cover's top edge, for the top of the page.
    pub top: RgbaColor,
    /// The cover's own top edge.
    pub cover_top: RgbaColor,
    /// The cover's own bottom edge.
    pub cover_bottom: RgbaColor,
    /// A deep shade of the cover's bottom edge, for the bottom of the page.
    pub bottom: RgbaColor,
}

impl CoverRamp {
    /// The ramp's colour `t` of the way along one of its three segments: 0 above the cover,
    /// 1 across it, 2 below it — matching the eased textures drawn on screen.
    pub fn at(&self, segment: usize, t: f64) -> RgbaColor {
        let stops = [self.top, self.cover_top, self.cover_bottom, self.bottom];
        let eased = match segment {
            0 => ease_top(t),
            2 => ease_bottom(t),
            _ => ease_smooth(t),
        };
        mix(stops[segment], stops[segment + 1], eased)
    }

    /// Soft full-height vertical wash `(top, bottom)` for the lyrics page aligned with the cover's
    /// overall brightness and main hue, keeping horizontal swipes from the cover page seamless.
    pub fn lyrics_stops(&self) -> (RgbaColor, RgbaColor) {
        let (outer_top_l, outer_top_c, outer_top_h) = oklch(self.top);
        let (ct_l, ct_c, ct_h) = oklch(self.cover_top);
        let (cb_l, cb_c, cb_h) = oklch(self.cover_bottom);
        let (bot_l, bot_c, bot_h) = oklch(self.bottom);
        let cover_lightness = (ct_l + cb_l) * 0.5;
        if cover_lightness >= 0.55 {
            // Light/bright cover: match the cover page's airy top and glide gently into a soft,
            // luminous wash carrying the cover's lower hue so the whole page stays light and calm.
            let top = self.top;
            let end_l = (outer_top_l - 0.09).clamp(0.75, 0.84);
            let end_c = cb_c.max(ct_c * 0.6).min(0.048);
            let end_h = if cb_c < 0.015 { outer_top_h } else { cb_h };
            (top, from_oklch(end_l, end_c, end_h))
        } else {
            // Dark/moody cover: keep a softly lifted deep top gliding smoothly into `bottom`.
            let top_l = outer_top_l.clamp(0.28, 0.42);
            let top_olive = (65.0..=130.0).contains(&outer_top_h);
            let top_c = outer_top_c
                .max(ct_c * 0.55)
                .min(if top_olive { 0.042 } else { 0.060 });
            let end_l = bot_l.clamp(0.18, 0.28);
            let end_olive = (65.0..=130.0).contains(&bot_h);
            let end_c = bot_c.min(if end_olive { 0.036 } else { 0.064 });
            (
                from_oklch(top_l, top_c, if ct_c < 0.015 { outer_top_h } else { ct_h }),
                from_oklch(end_l, end_c, bot_h),
            )
        }
    }
}

/// The ramp a player without a cover falls back to: one neutral surface from top to bottom.
pub fn fallback_ramp() -> CoverRamp {
    let surface = RgbaColor::new(20, 22, 25, 255);
    CoverRamp {
        top: surface,
        cover_top: surface,
        cover_bottom: surface,
        bottom: surface,
    }
}

/// Blend two hues cleanly along the shortest angular arc, weighted by `t` in `0..=1`.
fn blend_hue(a: f64, b: f64, t: f64) -> f64 {
    let diff = (b - a + 540.0).rem_euclid(360.0) - 180.0;
    (a + diff * t.clamp(0.0, 1.0)).rem_euclid(360.0)
}

/// Four stops from the cover's own top and bottom edges, extended softly into a harmonious top
/// and a deep grounded bottom without harsh fog bands or colour jumps.
pub fn extract_cover_ramp_rgba(width: u32, height: u32, pixels: &[u8]) -> Result<CoverRamp, String> {
    let expected_len = u64::from(width)
        .checked_mul(u64::from(height))
        .and_then(|length| length.checked_mul(4));
    if width == 0 || height == 0 || expected_len != Some(pixels.len() as u64) {
        return Err("Invalid RGBA dimensions".into());
    }
    let skip_y = ((f64::from(height) * EDGE_SKIP_Y).round() as u32).min(height / 8);
    let skip_x = ((f64::from(width) * EDGE_SKIP_X).round() as u32).min(width / 6);
    let top_depth = (f64::from(height) * TOP_EDGE_BAND).round().max(1.0) as u32;
    let bot_depth = (f64::from(height) * BOTTOM_EDGE_BAND).round().max(1.0) as u32;
    let columns = skip_x..width.saturating_sub(skip_x).max(skip_x + 1).min(width);
    let top = edge_oklab(
        pixels,
        width,
        columns.clone(),
        skip_y..(skip_y + top_depth).min(height),
        true,
    );
    let bottom = edge_oklab(
        pixels,
        width,
        columns,
        height.saturating_sub(skip_y + bot_depth)..height.saturating_sub(skip_y),
        false,
    );
    let neutral = [0.5, 0.0, 0.0];
    let (top_lab, bottom_lab) = (
        top.or(bottom).unwrap_or(neutral),
        bottom.or(top).unwrap_or(neutral),
    );
    let (cover_top, cover_bottom) = (from_oklab(top_lab), from_oklab(bottom_lab));
    let (top_l, top_c, top_h) = oklch(cover_top);
    let (bot_l, bot_c, bot_h) = oklch(cover_bottom);
    let (whole_c, whole_h) = cover_accent_oklab(pixels, width, height);

    // Near-neutral edges inherit hue gently from the whole cover instead of amplifying gray noise.
    let resolve_hue = |edge_c: f64, edge_h: f64| {
        if whole_c < 0.015 && edge_c < 0.015 {
            edge_h
        } else {
            blend_hue(whole_h, edge_h, (edge_c / 0.025).clamp(0.0, 1.0))
        }
    };
    let outer_top_h = resolve_hue(top_c, top_h);
    let outer_bot_h = resolve_hue(bot_c, bot_h);

    // Proportional top lift: light/mid covers open airy like paper; dark covers lift gently so
    // they never get a glaring bright fog band across the header.
    let top_lift = if top_l >= 0.48 {
        ((PALE_LIGHTNESS - top_l) * 0.65).clamp(0.0, 0.36)
    } else {
        (0.10 + 0.24 * (top_l / 0.48)).min((PALE_LIGHTNESS - top_l).max(0.0))
    };
    let outer_top_l = (top_l + top_lift).min(PALE_LIGHTNESS);
    let outer_top_c = if whole_c < 0.015 && top_c < 0.015 {
        0.0
    } else {
        let base_c = top_c.max(whole_c * 0.35);
        // Very light paper tones need softer chroma; darker slate tops can hold slightly more.
        let cap = if outer_top_l > 0.78 { 0.028 } else { 0.042 };
        (base_c * 0.55).min(cap)
    };

    // Keep very light/pastel bottoms airy so controls stay crisp dark-on-light; ground colourful
    // and darker bottoms cleanly while restraining dark-yellow/olive chroma so it stays rich espresso
    // rather than muddy brown.
    let outer_bot_l = if bot_l >= 0.78 {
        (bot_l - 0.12).clamp(0.70, 0.84)
    } else if bot_l > DEEP_LIGHTNESS {
        (bot_l * 0.34).clamp(0.15, 0.27)
    } else {
        (bot_l - 0.04).max(0.10)
    };
    let outer_bot_c = if whole_c < 0.015 && bot_c < 0.015 {
        0.0
    } else {
        let base_c = bot_c.max(whole_c * 0.35);
        let olive_band = outer_bot_l < 0.45 && (65.0..=130.0).contains(&outer_bot_h);
        let cap = if outer_bot_l >= 0.65 {
            0.036
        } else if olive_band {
            0.036
        } else {
            0.064
        };
        (base_c * 0.72).min(cap)
    };

    Ok(CoverRamp {
        top: from_oklch(outer_top_l, outer_top_c, outer_top_h),
        cover_top,
        cover_bottom,
        bottom: from_oklch(outer_bot_l, outer_bot_c, outer_bot_h),
    })
}

/// Cover-derived tonal ink set for one backdrop region (`header`, `lower`, or `lyrics`):
/// replaces flat white/black with cover-tinted light `surface` or deep `primary`, plus
/// `on_ink` (the paired opposite role drawn on top of filled `ink` buttons).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct InkSet {
    hue: f64,
    chroma: f64,
    tone: f64,
    /// Full-strength foreground (`surface` on dark backdrops, `primary` on light backdrops).
    pub ink: RgbaColor,
    /// Paired opposite foreground (`primary` inside light buttons, `surface` inside dark buttons).
    pub on_ink: RgbaColor,
}

impl InkSet {
    /// Returns a stepped translucent tier sharing this ink's exact cover-derived hue and tone,
    /// raising alpha from `base_alpha` up to `max_alpha` until every surface clears `min_contrast`.
    pub fn tier(
        &self,
        surfaces: &[RgbaColor],
        base_alpha: f64,
        min_contrast: f64,
        max_alpha: f64,
    ) -> RgbaColor {
        surfaces
            .iter()
            .map(|surface| {
                with_min_contrast_capped(
                    self.hue,
                    self.chroma,
                    self.tone,
                    base_alpha,
                    min_contrast,
                    max_alpha,
                    *surface,
                )
            })
            .max_by_key(|ink| ink.a)
            .expect("an ink needs a surface to sit on")
    }
}

/// Resolves a cover-derived tonal [`InkSet`] over `surfaces` anchored to `seed` (the cover's
/// dominant color). Chooses whichever of the cover's luminous light `surface` or deep `primary`
/// keeps stronger contrast across all `surfaces`, and pairs it with the opposite role for `on_ink`.
///
/// # Panics
///
/// Panics when `surfaces` is empty: an ink needs something to be drawn on.
pub fn ink_set_over(surfaces: &[RgbaColor], seed: RgbaColor) -> InkSet {
    let first = surfaces
        .first()
        .copied()
        .expect("an ink needs a surface to sit on");
    let local = Hct::new(Rgb::new(first.r, first.g, first.b));
    let cover = Hct::new(Rgb::new(seed.r, seed.g, seed.b));
    let (local_h, local_c) = (local.get_hue(), local.get_chroma());
    let (cover_h, cover_c) = (cover.get_hue(), cover.get_chroma());

    // Blend the cover's dominant hue toward the local backdrop edge when that edge is chromatic
    // itself, while keeping grayscale/neutral covers neutral without inventing hue.
    let eff_chroma = cover_c.max(local_c * 1.35);
    let hue = if eff_chroma < 6.0 {
        cover_h
    } else if local_c < 6.0 {
        cover_h
    } else if cover_c < 6.0 {
        local_h
    } else {
        blend_hue(cover_h, local_h, ((local_c - 6.0) / 18.0).clamp(0.0, 0.72))
    };

    let ((surface_tone, surface_chroma), (primary_tone, primary_chroma)) =
        tonal_ink_params(hue, eff_chroma);
    let worst = |tone: f64, chroma: f64| {
        let color = RgbaColor::from_hct(hue, chroma, tone, 1.0);
        surfaces
            .iter()
            .map(|surface| contrast_ratio(color, *surface))
            .fold(f64::MAX, f64::min)
    };
    let use_surface = worst(surface_tone, surface_chroma) * 1.15
        >= worst(primary_tone, primary_chroma);

    if use_surface {
        let (tone, ink) =
            ensure_opaque_contrast(hue, surface_chroma, surface_tone, true, 4.5, surfaces);
        let on_ink = RgbaColor::from_hct(hue, primary_chroma, primary_tone, 1.0);
        InkSet {
            hue,
            chroma: surface_chroma,
            tone,
            ink,
            on_ink,
        }
    } else {
        let (tone, ink) =
            ensure_opaque_contrast(hue, primary_chroma, primary_tone, false, 4.5, surfaces);
        let on_ink = RgbaColor::from_hct(hue, surface_chroma, surface_tone, 1.0);
        InkSet {
            hue,
            chroma: primary_chroma,
            tone,
            ink,
            on_ink,
        }
    }
}

/// An ink that reads over every surface in `surfaces`, derived from the region's own tonal pair.
///
/// # Panics
///
/// Panics when `surfaces` is empty: an ink needs something to be drawn on.
pub fn ink_over(surfaces: &[RgbaColor], base_alpha: f64, min_contrast: f64) -> RgbaColor {
    let first = surfaces
        .first()
        .copied()
        .expect("an ink needs a surface to sit on");
    let set = ink_set_over(surfaces, first);
    if base_alpha >= 0.99 {
        set.ink
    } else {
        set.tier(surfaces, base_alpha, min_contrast, 0.96)
    }
}

/// The cover's visual dominant color in HCT, with the population-weighted average tone.
#[derive(Clone, Copy, Debug)]
struct Dominant {
    hue: f64,
    chroma: f64,
    tone: f64,
    average_tone: f64,
}

fn dominant_rgba(width: u32, height: u32, pixels: &[u8]) -> Result<Option<Dominant>, String> {
    let expected_len = u64::from(width)
        .checked_mul(u64::from(height))
        .and_then(|length| length.checked_mul(4));
    if width == 0 || height == 0 || expected_len != Some(pixels.len() as u64) {
        return Err("Invalid RGBA dimensions".into());
    }
    let sampled = sample_pixels(width, height, pixels, None);
    if sampled.is_empty() {
        return Ok(None);
    }
    let quantized = QuantizerCelebi::quantize(&sampled, 128);
    let mut entries: Vec<(Hct, u32)> = quantized
        .color_to_count
        .into_iter()
        .filter(|(_, count)| *count > 0)
        .map(|(rgb, count)| (Hct::new(rgb), count))
        .collect();
    if entries.is_empty() {
        return Ok(None);
    }
    entries.sort_by(|a, b| b.1.cmp(&a.1));

    let total: f64 = entries.iter().map(|(_, count)| f64::from(*count)).sum();
    let average_tone: f64 = entries
        .iter()
        .map(|(hct, count)| hct.get_tone() * f64::from(*count))
        .sum::<f64>()
        / total;

    // Merge neighboring quantized bins so smooth gradients keep their true area weight.
    struct Cluster {
        seed_hue: f64,
        seed_chroma: f64,
        seed_tone: f64,
        weight: f64,
        hue_cos: f64,
        hue_sin: f64,
        chroma_sum: f64,
        tone_sum: f64,
    }
    let mut clusters: Vec<Cluster> = Vec::new();
    for (hct, count) in entries {
        let w = f64::from(count);
        let h = hct.get_hue();
        let c = hct.get_chroma();
        let t = hct.get_tone();
        let rad = h.to_radians();
        if let Some(cluster) = clusters.iter_mut().find(|existing| {
            let tone_close = (existing.seed_tone - t).abs() <= 14.0;
            let both_neutral = existing.seed_chroma < 8.0 && c < 8.0;
            tone_close && (both_neutral || hue_distance(existing.seed_hue, h) <= 18.0)
        }) {
            cluster.weight += w;
            cluster.hue_cos += rad.cos() * w * c.max(1.0);
            cluster.hue_sin += rad.sin() * w * c.max(1.0);
            cluster.chroma_sum += c * w;
            cluster.tone_sum += t * w;
        } else {
            clusters.push(Cluster {
                seed_hue: h,
                seed_chroma: c,
                seed_tone: t,
                weight: w,
                hue_cos: rad.cos() * w * c.max(1.0),
                hue_sin: rad.sin() * w * c.max(1.0),
                chroma_sum: c * w,
                tone_sum: t * w,
            });
        }
    }

    let winner = clusters
        .into_iter()
        .max_by(|a, b| {
            let score = |cluster: &Cluster| {
                let pop = cluster.weight / total;
                let chroma = cluster.chroma_sum / cluster.weight;
                let tone = cluster.tone_sum / cluster.weight;
                // Population leads so the background matches the cover's dominant area;
                // a gentle chroma preference breaks ties in favor of expressive artwork over borders.
                let chroma_boost = 1.0 + 0.65 * (chroma / 48.0).min(1.0);
                let extreme_penalty = if chroma < 6.0 && !(4.0..=98.0).contains(&tone) {
                    0.55
                } else {
                    1.0
                };
                pop * chroma_boost * extreme_penalty
            };
            score(a).total_cmp(&score(b))
        })
        .unwrap();

    let hue = if winner.hue_sin.abs() < 1e-6 && winner.hue_cos.abs() < 1e-6 {
        winner.seed_hue
    } else {
        winner.hue_sin.atan2(winner.hue_cos).to_degrees().rem_euclid(360.0)
    };
    let chroma = winner.chroma_sum / winner.weight;
    let tone = winner.tone_sum / winner.weight;
    Ok(Some(Dominant { hue, chroma, tone, average_tone }))
}

/// Decodes artwork under the same size and memory limits as palette extraction.
pub fn decode_cover<R: std::io::BufRead + std::io::Seek>(
    mut reader: image::ImageReader<R>,
) -> Result<image::RgbaImage, String> {
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    Ok(reader.decode().map_err(|e| e.to_string())?.to_rgba8())
}

/// File decoding and adaptive cover theme extraction.
pub fn extract_cover_theme_file(path: impl AsRef<Path>) -> Result<CoverTheme, String> {
    let reader = image::ImageReader::open(path)
        .map_err(|e| e.to_string())?
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let image = decode_cover(reader)?;
    extract_cover_theme_rgba(image.width(), image.height(), image.as_raw())
}

/// One appearance of a decorative cover-tinted backdrop: `ink` draws faint marks,
/// `glow` washes the area behind them. Both are meant to be used at low opacity.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SkyInk {
    pub ink: String,
    pub glow: String,
}

/// Restrained light/dark tints derived from a cover's dominant hue, for backdrops
/// that must never compete with the content drawn over them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct CoverSky {
    pub light: SkyInk,
    pub dark: SkyInk,
}

fn hex(hue: f64, chroma: f64, tone: f64) -> String {
    let c = RgbaColor::from_hct(hue, chroma, tone, 1.0);
    format!("#{:02x}{:02x}{:02x}", c.r, c.g, c.b)
}

fn build_cover_sky(d: Dominant) -> CoverSky {
    // Near-neutral covers stay neutral rather than inventing a hue; colorful covers are
    // capped so the backdrop reads as a tint of the cover, never as a second accent.
    let neutral = d.chroma < 6.0;
    let ink = if neutral { d.chroma } else { d.chroma.clamp(18.0, 40.0) };
    let glow = if neutral { d.chroma } else { (d.chroma * 0.4).clamp(6.0, 14.0) };
    CoverSky {
        light: SkyInk { ink: hex(d.hue, ink, 52.0), glow: hex(d.hue, glow, 90.0) },
        dark: SkyInk { ink: hex(d.hue, ink * 0.85, 80.0), glow: hex(d.hue, glow, 28.0) },
    }
}

/// Backdrop tints from RGBA pixels; `None` when the image has no opaque pixels.
pub fn extract_cover_sky_rgba(width: u32, height: u32, pixels: &[u8]) -> Result<Option<CoverSky>, String> {
    Ok(dominant_rgba(width, height, pixels)?.map(build_cover_sky))
}

/// Backdrop tints from encoded image bytes (any format the `image` crate decodes).
pub fn extract_cover_sky_bytes(bytes: &[u8]) -> Result<Option<CoverSky>, String> {
    let reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let image = decode_cover(reader)?;
    extract_cover_sky_rgba(image.width(), image.height(), image.as_raw())
}

fn tonal_palette(source: Rgb) -> Vec<Color> {
    let source = Hct::new(source);
    let palette = TonalPalette::of(source.get_hue(), source.get_chroma().clamp(24.0, 48.0));
    TONES.map(|tone| Color::rgb(palette.tone(tone))).to_vec()
}

/// Material tones from a stable blue-gray source, also used for neutral or transparent artwork.
pub fn fallback_palette() -> Vec<Color> {
    tonal_palette(FALLBACK_SOURCE)
}

/// Generate an exact HCT tone from a palette color, including player tones 15 and 38.
pub fn tone(source: &Color, tone: i32) -> Color {
    let hct = Hct::new(Rgb::new(source.r, source.g, source.b));
    Color::rgb(TonalPalette::of(hct.get_hue(), hct.get_chroma()).tone(tone.clamp(0, 100)))
}

/// Generate the five cover roles from an application accent when artwork is absent.
pub fn from_rgb(r: u8, g: u8, b: u8) -> Vec<Color> {
    tonal_palette(Rgb::new(r, g, b))
}

/// A request generation. Advancing invalidates every older asynchronous completion.
#[derive(Default)]
pub struct RequestVersion(u64);
impl RequestVersion {
    pub fn advance(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(1);
        self.0
    }
    pub fn accepts(&self, version: u64) -> bool {
        self.0 == version
    }
}

// A fixed hash makes sampling repeatable while avoiding a regular sampling lattice
// that could repeatedly select the same column of striped artwork.
fn sample_hash(mut value: u32) -> u32 {
    value ^= value >> 16;
    value = value.wrapping_mul(0x7feb_352d);
    value ^= value >> 15;
    value = value.wrapping_mul(0x846c_a68b);
    value ^ (value >> 16)
}

fn sample_pixels(width: u32, height: u32, pixels: &[u8], focus: Option<[f64; 2]>) -> Vec<Rgb> {
    let crop = focus.map_or([width, height], |_| {
        [width, height].map(|size| (f64::from(size) * 0.2).round().max(1.0) as u32)
    });
    let start = focus.map_or([0, 0], |point| {
        [0, 1].map(|axis| {
            (point[axis] * f64::from([width, height][axis]) - f64::from(crop[axis]) / 2.0)
                .round()
                .clamp(0.0, f64::from([width, height][axis] - crop[axis])) as u32
        })
    });
    let samples = crop.map(|size| size.min(SAMPLE_SIDE));
    let mut sampled = Vec::with_capacity((samples[0] * samples[1]) as usize);
    // Partition both dimensions into nonempty cells and pick one pixel per cell.
    // Small images are sampled in full; large images contribute at most 128² pixels.
    for y in 0..samples[1] {
        let top = (u64::from(y) * u64::from(crop[1]) / u64::from(samples[1])) as u32;
        let bottom = (u64::from(y + 1) * u64::from(crop[1]) / u64::from(samples[1])) as u32;
        for x in 0..samples[0] {
            let left = (u64::from(x) * u64::from(crop[0]) / u64::from(samples[0])) as u32;
            let right = (u64::from(x + 1) * u64::from(crop[0]) / u64::from(samples[0])) as u32;
            let index = y * samples[0] + x;
            let px = start[0] + left + sample_hash(index) % (right - left);
            let py = start[1] + top + sample_hash(index.wrapping_add(0x9e37_79b9)) % (bottom - top);
            let offset = ((u64::from(py) * u64::from(width) + u64::from(px)) * 4) as usize;
            if pixels[offset + 3] >= MIN_ALPHA {
                sampled.push(Rgb::new(
                    pixels[offset],
                    pixels[offset + 1],
                    pixels[offset + 2],
                ));
            }
        }
    }
    sampled
}

/// Extract five Material HCT tones (30, 50, 70, 85, 95), darkest first.
/// Pixels use straight-alpha RGBA; alpha below 125 is ignored.
/// The default samples the full image. A normalized focus selects a 20% crop.
pub fn extract_rgba(
    width: u32,
    height: u32,
    pixels: &[u8],
    focus: Option<[f64; 2]>,
) -> Result<Vec<Color>, String> {
    let expected_len = u64::from(width)
        .checked_mul(u64::from(height))
        .and_then(|length| length.checked_mul(4));
    if width == 0 || height == 0 || expected_len != Some(pixels.len() as u64) {
        return Err("Invalid RGBA dimensions".into());
    }
    if focus.is_some_and(|f| f.iter().any(|v| !v.is_finite() || *v < 0.0 || *v > 1.0)) {
        return Err("Focus must be within 0..1".into());
    }
    let sampled = sample_pixels(width, height, pixels, focus);
    if sampled.is_empty() {
        return Ok(fallback_palette());
    }
    let result = QuantizerCelebi::quantize(&sampled, 256);
    let source = Score::score(
        &result.color_to_count,
        Some(1),
        Some(FALLBACK_SOURCE),
        Some(true),
    )[0];
    Ok(tonal_palette(source))
}

/// File decoding and extraction are independent of app/UI state.
pub fn extract_file(path: impl AsRef<Path>) -> Result<Vec<Color>, String> {
    let mut reader = image::ImageReader::open(path)
        .map_err(|e| e.to_string())?
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().map_err(|e| e.to_string())?.to_rgba8();
    extract_rgba(image.width(), image.height(), image.as_raw(), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn solid(r: u8, g: u8, b: u8) -> Vec<u8> {
        [r, g, b, 255].repeat(32 * 32)
    }

    #[test]
    fn sky_tints_stay_neutral_for_grey_covers_and_keep_the_hue_of_colorful_ones() {
        let grey = extract_cover_sky_rgba(32, 32, &solid(128, 128, 128)).unwrap().unwrap();
        let rgb = |hex: &str| u32::from_str_radix(&hex[1..], 16).unwrap();
        let spread = |hex: &str| {
            let n = rgb(hex);
            let (r, g, b) = ((n >> 16) & 255, (n >> 8) & 255, n & 255);
            r.max(g).max(b) - r.min(g).min(b)
        };
        assert!(spread(&grey.light.ink) <= 6, "{}", grey.light.ink);
        let blue = extract_cover_sky_rgba(32, 32, &solid(30, 80, 200)).unwrap().unwrap();
        let n = rgb(&blue.light.ink);
        assert!(n & 255 > (n >> 16) & 255, "{}", blue.light.ink);
        // Dark ink is lighter than light ink, and each glow sits near its background.
        let tone = |hex: &str| {
            let n = rgb(hex);
            Hct::new(Rgb::new((n >> 16) as u8, (n >> 8) as u8, n as u8)).get_tone()
        };
        assert!(tone(&blue.dark.ink) > 70.0);
        assert!(tone(&blue.light.glow) > 85.0);
    }

    #[test]
    fn stale_palette_results_never_replace_the_selected_cover() {
        let mut version = RequestVersion::default();
        let first = version.advance();
        let second = version.advance();
        assert!(!version.accepts(first));
        assert!(version.accepts(second));
        let cleared = version.advance();
        assert!(!version.accepts(second));
        assert!(version.accepts(cleared));
        let palette = fallback_palette();
        assert_ne!(tone(&palette[1], 15).hex, tone(&palette[1], 38).hex);
    }

    #[test]
    fn samples_are_bounded_and_cover_both_dimensions_without_stride_bias() {
        let width = 1024;
        let height = 512;
        let mut pixels = vec![0; width as usize * height as usize * 4];
        for y in 0..height {
            for x in 0..width {
                let offset = ((y * width + x) * 4) as usize;
                pixels[offset..offset + 4].copy_from_slice(&[
                    (x % 4) as u8,
                    (y % 4) as u8,
                    ((y / 128) * 4 + x / 256) as u8,
                    255,
                ]);
            }
        }
        let sampled = sample_pixels(width, height, &pixels, None);
        assert_eq!(sampled.len(), (SAMPLE_SIDE * SAMPLE_SIDE) as usize);
        for channel in 0..4 {
            assert!(sampled.iter().any(|rgb| rgb.red == channel));
            assert!(sampled.iter().any(|rgb| rgb.green == channel));
        }
        for region in 0..16 {
            assert!(sampled.iter().any(|rgb| rgb.blue == region));
        }
        assert_eq!(sampled, sample_pixels(width, height, &pixels, None));
    }

    #[test]
    fn ink_set_replaces_flat_white_and_black_with_cover_surface_and_primary_tiers() {
        let chroma_of = |c: RgbaColor| Hct::new(Rgb::new(c.r, c.g, c.b)).get_chroma();
        let tone_of = |c: RgbaColor| Hct::new(Rgb::new(c.r, c.g, c.b)).get_tone();

        // Dark blue cover: light cover-tinted `surface` for text, deep `primary` for `on_ink`.
        let dark_bg = RgbaColor::new(18, 34, 68, 255);
        let blue_seed = RgbaColor::new(30, 88, 210, 255);
        let dark_set = ink_set_over(&[dark_bg], blue_seed);
        assert!(tone_of(dark_set.ink) > 88.0, "dark backdrop should use light surface ink");
        assert!(chroma_of(dark_set.ink) >= 12.0, "surface ink should carry cover tint, not flat white");
        assert!(tone_of(dark_set.on_ink) < 35.0, "on_ink inside light button should be deep primary");
        assert!(chroma_of(dark_set.on_ink) >= 24.0, "primary on_ink should carry cover chroma, not flat black");
        assert!(contrast_ratio(dark_set.ink, dark_bg) >= 4.5);
        assert!(contrast_ratio(dark_set.on_ink, dark_set.ink) >= 7.0);

        // Three-tier lyrics ladder shares RGB hue/tone and steps down cleanly in alpha.
        let tier2 = dark_set.tier(&[dark_bg], 0.62, 3.8, 0.78);
        let tier3 = dark_set.tier(&[dark_bg], 0.56, 3.0, 0.68);
        assert_eq!((tier2.r, tier2.g, tier2.b), (dark_set.ink.r, dark_set.ink.g, dark_set.ink.b));
        assert_eq!((tier3.r, tier3.g, tier3.b), (dark_set.ink.r, dark_set.ink.g, dark_set.ink.b));
        assert!(dark_set.ink.a > tier2.a && tier2.a > tier3.a);

        // Light warm rose cover: deep cover-tinted `primary` for text, light `surface` for `on_ink`.
        let light_bg = RgbaColor::new(238, 214, 210, 255);
        let red_seed = RgbaColor::new(204, 66, 58, 255);
        let light_set = ink_set_over(&[light_bg], red_seed);
        assert!(tone_of(light_set.ink) < 35.0, "light backdrop should use deep primary ink");
        assert!(chroma_of(light_set.ink) >= 24.0, "primary ink should carry cover chroma, not flat black");
        assert!(tone_of(light_set.on_ink) > 88.0, "on_ink inside dark button should be light surface");
        assert!(chroma_of(light_set.on_ink) >= 12.0, "surface on_ink should carry cover tint");
        assert!(contrast_ratio(light_set.ink, light_bg) >= 4.5);
        assert!(contrast_ratio(light_set.on_ink, light_set.ink) >= 7.0);

        // Grayscale/B&W cover stays neutral without inventing a fake tint.
        let grey_bg = RgbaColor::new(28, 28, 28, 255);
        let grey_set = ink_set_over(&[grey_bg], RgbaColor::new(128, 128, 128, 255));
        assert!(chroma_of(grey_set.ink) <= 3.0);
        assert!(chroma_of(grey_set.on_ink) <= 3.0);
    }

    #[test]
    fn samples_every_pixel_of_small_and_thin_images() {
        for (width, height) in [(1, 1), (1, 128), (128, 1), (17, 23)] {
            let pixels = vec![255; width as usize * height as usize * 4];
            assert_eq!(
                sample_pixels(width, height, &pixels, None).len(),
                (width * height) as usize
            );
        }
    }
}
