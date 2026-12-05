import { hexToOklch, oklch } from "../../ui/theme/palette";

/** The cover supplies hue and chroma. Every surface, action and ink keeps independent WCAG contrast. */
export function playlistDetailPalette(accent: string | undefined, dark: boolean) {
  const [, chroma, hue] = accent ? hexToOklch(accent) : [0, 0, 0];
  const neutral = chroma < 0.02;
  const tone = (lightness: number, maxChroma: number, alpha?: number) =>
    oklch(lightness, neutral ? 0 : Math.min(chroma, maxChroma), hue, alpha);
  const bgL = dark ? 0.155 : 0.985;
  const bgC = dark ? 0.016 : 0.007;
  const primaryBg = neutral
    ? oklch(dark ? 0.93 : 0.20, 0, 0)
    : dark
      ? oklch(0.80, Math.min(Math.max(chroma * 0.85, 0.08), 0.12), hue)
      : oklch(0.45, Math.min(Math.max(chroma * 0.95, 0.09), 0.14), hue);
  const accentInk = neutral
    ? oklch(dark ? 0.96 : 0.22, 0, 0)
    : dark
      ? oklch(0.80, Math.min(Math.max(chroma * 0.95, 0.10), 0.14), hue)
      : oklch(0.45, Math.min(Math.max(chroma, 0.10), 0.15), hue);
  return {
    background: tone(bgL, bgC),
    barSurface: tone(bgL, bgC, 0.88),
    backSurface: dark ? tone(0.22, 0.018, 0.72) : tone(0.99, 0.004, 0.78),
    foreground: dark ? tone(0.96, 0.010) : tone(0.20, 0.030),
    muted: dark ? tone(0.72, 0.020) : tone(0.47, 0.025),
    divider: dark ? tone(0.96, 0.010, 0.09) : tone(0.20, 0.020, 0.07),
    playingRow: dark ? tone(0.245, 0.042, 0.75) : tone(0.925, 0.034, 0.72),
    accentInk,
    backdropOpacity: dark ? 0.56 : 0.36,
    heroStops: dark
      ? [tone(bgL, bgC, 0.20), tone(bgL, bgC, 0.34), tone(bgL, bgC, 0.60), tone(bgL, bgC, 0.84), tone(bgL, bgC, 0.96), tone(bgL, bgC)] as const
      : [tone(bgL, bgC, 0.14), tone(bgL, bgC, 0.28), tone(bgL, bgC, 0.56), tone(bgL, bgC, 0.82), tone(bgL, bgC, 0.96), tone(bgL, bgC)] as const,
    coverBorder: dark ? "#ffffff22" : "#00000014",
    coverShadow: dark ? "#00000088" : tone(0.16, 0.045, 0.24),
    primary: {
      background: primaryBg,
      foreground: dark ? (neutral ? oklch(0.16, 0, 0) : tone(0.17, 0.025)) : "#ffffff",
    },
    secondary: {
      background: dark ? tone(0.245, 0.024) : tone(0.938, 0.018),
      foreground: dark ? tone(0.94, 0.014) : tone(0.24, 0.036),
      border: dark ? tone(0.96, 0.010, 0.10) : tone(0.20, 0.020, 0.07),
    },
  };
}

/** Colors shared by the detail hero, sticky navigation bar, and recycled track rows. */
export type PlaylistDetailPalette = ReturnType<typeof playlistDetailPalette>;
