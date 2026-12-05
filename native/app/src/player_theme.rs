//! Runtime cover colors are data; widgets consume only the semantic roles below.
use crate::mobile_poster::CoverTextures;
use haiku_palette::{CoverRamp, CoverTheme, RgbaColor, ink_over};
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

// Where the chrome sits along the ramp, as a segment and a fraction of it. The player is a fixed
// stack — header, cover, song information, transport — so these hold at every page size, and each
// ink only has to clear the surface under its own element. The ramp runs from a pale top to a deep
// bottom, so one ink cannot serve the whole page.
const HEADER: (usize, f64) = (0, 0.53);
const BODY: (usize, f64) = (2, 0.15);
const TRANSPORT: (usize, f64) = (2, 0.48);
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
    let [header, body, transport] = [surface(HEADER), surface(BODY), surface(TRANSPORT)];
    // The lyrics page settles on the ramp's deep end, so its ink only has to clear that.
    let lyrics = [ramp.bottom];

    // The surface under the header and under the transport, for the icons drawn on top of them.
    tokens.set_color("mobile-player-shade-top", adaptive(header));
    tokens.set_color("mobile-player-shade-bottom", adaptive(transport));
    tokens.set_color("mobile-player-header-ink", adaptive(ink_over(&[header], 1.0, 4.5)));
    tokens.set_color(
        "mobile-player-header-inactive",
        adaptive(ink_over(&[header], 0.62, 3.2)),
    );
    tokens.set_color("mobile-player-ink", adaptive(ink_over(&[body], 1.0, 4.5)));
    tokens.set_color("mobile-player-secondary", adaptive(ink_over(&[body], 0.7, 4.6)));
    tokens.set_color("mobile-player-weak", adaptive(ink_over(&[body], 0.18, 1.0)));
    tokens.set_color(
        "mobile-player-transport-ink",
        adaptive(ink_over(&[transport], 1.0, 4.5)),
    );
    tokens.set_color(
        "mobile-player-transport-secondary",
        adaptive(ink_over(&[transport], 0.7, 4.6)),
    );
    tokens.set_color("mobile-player-lyric-ink", adaptive(ink_over(&lyrics, 1.0, 4.5)));
    tokens.set_color(
        "mobile-player-lyric-secondary",
        adaptive(ink_over(&lyrics, 0.7, 4.6)),
    );
    tokens.set_color(
        "mobile-player-lyric-inactive",
        adaptive(ink_over(&lyrics, 0.56, 3.2)),
    );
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
