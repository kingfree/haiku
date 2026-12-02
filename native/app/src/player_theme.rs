//! Runtime cover colors are data; widgets consume only the semantic roles below.
use crate::mobile_poster::CoverEdges;
use haiku_palette::{CoverTheme, RgbaColor};
use std::sync::Arc;
use nsh_core::{Hsla, Rgba, prelude::*};

/// Everything the player derives from one cover. The edge textures settle on exactly the
/// `edges` colours, so they are locked to a track together with the theme.
#[derive(Clone, PartialEq)]
pub(crate) struct PlayerPalette {
    pub cover: CoverTheme,
    pub edges: [RgbaColor; 2],
    pub textures: Arc<CoverEdges>,
}

fn adaptive(c: RgbaColor) -> AdaptiveColor {
    AdaptiveColor::from(Hsla::from(Rgba {
        r: f32::from(c.r) / 255.0,
        g: f32::from(c.g) / 255.0,
        b: f32::from(c.b) / 255.0,
        a: f32::from(c.a) / 255.0,
    }))
}

pub(crate) fn apply_into(tokens: &mut nsh_core::element::Tokens, cover: Option<&PlayerPalette>) {
    let fallback;
    let theme = match cover {
        Some(palette) => &palette.cover,
        None => {
            fallback = haiku_palette::cover_theme_from_rgb(20, 22, 25);
            &fallback
        }
    };
    let [top, bottom] = cover.map_or([theme.background; 2], |palette| palette.edges);
    tokens.set_color("mobile-player-shade-top", adaptive(top));
    tokens.set_color("mobile-player-shade-bottom", adaptive(bottom));
    tokens.set_color("mobile-player-ink", adaptive(theme.foreground));
    tokens.set_color("mobile-player-secondary", adaptive(theme.muted));
    tokens.set_color("mobile-player-inactive", adaptive(theme.muted));
    tokens.set_color("mobile-player-weak", adaptive(theme.lyric_inactive));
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
