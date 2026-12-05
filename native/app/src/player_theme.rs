//! Runtime cover colors are data; widgets consume only the semantic roles below.
use crate::mobile_poster::CoverTextures;
use haiku_palette::{CoverRamp, CoverTheme, RgbaColor, ink_set_over};
use nsh_core::{Hsla, Rgba, prelude::*};
use std::sync::Arc;

/// Everything the player derives from one cover. The ramp's segments are locked to a track
/// together with the theme, so a cover and the surface around it always switch as one.
#[derive(Clone, PartialEq)]
pub(crate) struct PlayerPalette {
    pub cover: CoverTheme,
    pub ramp: CoverRamp,
    pub textures: Arc<CoverTextures>,
}

fn adaptive(c: RgbaColor) -> AdaptiveColor {
    AdaptiveColor::from(Hsla::from(Rgba {
        r: f32::from(c.r) / 255.0,
        g: f32::from(c.g) / 255.0,
        b: f32::from(c.b) / 255.0,
        a: f32::from(c.a) / 255.0,
    }))
}

// Where the chrome sits along the ramp, as a segment and a fraction of it. The top header (and
// lyrics page title) read over the upper segment; song info, seek bar and transport form one
// lower control block and share one ink polarity so title, rail and buttons never clash.
const HEADER: (usize, f64) = (0, 0.53);
const LOWER_TOP: (usize, f64) = (2, 0.35);
const LOWER_MID: (usize, f64) = (2, 0.58);
const TRANSPORT: (usize, f64) = (2, 0.82);
pub(crate) fn apply_into(tokens: &mut nsh_core::element::Tokens, cover: Option<&PlayerPalette>) {
    let fallback;
    let (theme, ramp) = match cover {
        Some(palette) => (&palette.cover, &palette.ramp),
        None => {
            fallback = (
                haiku_palette::cover_theme_from_rgb(20, 22, 25),
                haiku_palette::fallback_ramp(),
            );
            (&fallback.0, &fallback.1)
        }
    };
    let surface = |(segment, at): (usize, f64)| ramp.at(segment, at);
    let header = surface(HEADER);
    let header_surfaces = [header, ramp.cover_top];
    let transport = surface(TRANSPORT);
    let lower_surfaces = [surface(LOWER_TOP), surface(LOWER_MID), transport];
    // The lyrics page uses one full-height wash across `lyrics_stops()`.
    let (lyrics_top, lyrics_bottom) = ramp.lyrics_stops();
    let lyrics = [lyrics_top, lyrics_bottom];

    let header_set = ink_set_over(&header_surfaces, theme.seed);
    let lower_set = ink_set_over(&lower_surfaces, theme.seed);
    let lyrics_set = ink_set_over(&lyrics, theme.seed);

    // The surface under the header and under the transport, plus cover-derived light `surface`
    // and deep `primary` foreground roles replacing flat white and black.
    tokens.set_color("mobile-player-shade-top", adaptive(header));
    tokens.set_color("mobile-player-shade-bottom", adaptive(transport));
    tokens.set_color("mobile-player-header-ink", adaptive(header_set.ink));
    tokens.set_color(
        "mobile-player-header-inactive",
        adaptive(header_set.tier(&header_surfaces, 0.40, 1.0, 0.44)),
    );
    let lower_ink = lower_set.ink;
    let lower_secondary = lower_set.tier(&lower_surfaces, 0.68, 4.2, 0.84);
    let lower_buffered = lower_set.tier(&lower_surfaces, 0.38, 1.0, 0.42);
    let lower_weak = lower_set.tier(&lower_surfaces, 0.16, 1.0, 0.20);
    tokens.set_color("mobile-player-ink", adaptive(lower_ink));
    tokens.set_color("mobile-player-secondary", adaptive(lower_secondary));
    tokens.set_color("mobile-player-buffered", adaptive(lower_buffered));
    tokens.set_color("mobile-player-weak", adaptive(lower_weak));
    tokens.set_color("mobile-player-transport-ink", adaptive(lower_ink));
    tokens.set_color("mobile-player-transport-secondary", adaptive(lower_secondary));
    tokens.set_color("mobile-player-on-ink", adaptive(lower_set.on_ink));
    tokens.set_color("mobile-player-lyric-surface", adaptive(lyrics_bottom));
    // Lyrics retain three distinct tiers derived from the cover's tonal ink: sung/active (`ink`),
    // unsung active (`secondary`), and non-current lines (`inactive`, further dimmed in `lyrics_view`).
    tokens.set_color("mobile-player-lyric-ink", adaptive(lyrics_set.ink));
    tokens.set_color(
        "mobile-player-lyric-secondary",
        adaptive(lyrics_set.tier(&lyrics, 0.62, 3.8, 0.78)),
    );
    tokens.set_color(
        "mobile-player-lyric-inactive",
        adaptive(lyrics_set.tier(&lyrics, 0.56, 3.0, 0.68)),
    );
    tokens.set_color("mobile-player-lyric-on-ink", adaptive(lyrics_set.on_ink));
    tokens.set_color("now-playing-background", adaptive(theme.background));
    tokens.set_color("now-playing-shade-top", adaptive(theme.shade_top));
    tokens.set_color("now-playing-shade-bottom", adaptive(theme.shade_bottom));
    tokens.set_color("now-playing-foreground", adaptive(theme.foreground));
    tokens.set_color("now-playing-muted", adaptive(theme.muted));
    tokens.set_color("now-playing-surface", adaptive(theme.surface));
    tokens.set_color("lyric-active", adaptive(theme.lyric_active));
    tokens.set_color("lyric-inactive", adaptive(theme.lyric_inactive));
    tokens.set_color("now-playing-progress-track", adaptive(theme.progress_track));
    tokens.set_color(
        "now-playing-progress-buffered",
        adaptive(theme.progress_buffered),
    );
}

thread_local! {
    /// The app theme (brand, light/dark) last applied, without cover colors. `set_tokens` is
    /// queued, so composing from `tokens()` could resurrect a theme a pending write replaced.
    static BASE: std::cell::RefCell<Option<nsh_core::element::Tokens>> = const { std::cell::RefCell::new(None) };
}

/// Records the app theme every later cover update composes onto.
pub(crate) fn set_base(tokens: nsh_core::element::Tokens) {
    BASE.with(|base| *base.borrow_mut() = Some(tokens));
}

pub(crate) fn apply(cover: Option<&PlayerPalette>) {
    untracked(|| {
        let mut tokens = BASE
            .with(|base| base.borrow().clone())
            .unwrap_or_else(|| (*nsh_core::element::tokens()).clone());
        apply_into(&mut tokens, cover);
        set_tokens(tokens);
    });
}
