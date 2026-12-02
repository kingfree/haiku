import { hexToOklch, oklch } from "../../ui/theme/palette";

/** The cover supplies hue and chroma. Each reading surface and its ink have independent lightness. */
export function playlistDetailPalette(accent: string | undefined, dark: boolean) {
  const [, chroma, hue] = accent ? hexToOklch(accent) : [0, 0, 0];
  const tone = (lightness: number, maxChroma: number, alpha?: number) =>
    oklch(lightness, Math.min(chroma, maxChroma), hue, alpha);
  return {
    background: dark ? tone(0.215, 0.017) : tone(0.986, 0.003),
    foreground: dark ? tone(0.963, 0.014) : tone(0.281, 0.037),
    muted: dark ? tone(0.801, 0.027) : tone(0.467, 0.031),
    shade: dark ? tone(0.224, 0.03, 0.85) : tone(0.264, 0.032, 0.65),
    reading: dark ? tone(0.298, 0.034) : tone(0.946, 0.02),
    chip: dark ? tone(0.428, 0.042) : tone(0.912, 0.031),
    chipInk: dark ? tone(0.955, 0.025) : tone(0.394, 0.052),
    primary: {
      background: dark ? tone(0.847, 0.078) : tone(0.415, 0.066),
      foreground: dark ? tone(0.295, 0.046) : tone(1, 0),
    },
    secondary: {
      background: dark ? tone(0.387, 0.043) : tone(0.97, 0.012),
      foreground: dark ? tone(0.951, 0.026) : tone(0.383, 0.057),
      border: dark ? tone(0.682, 0.047) : tone(0.585, 0.051),
    },
  };
}

/** Colors shared by the playlist header and its recycled track rows. */
export type PlaylistDetailPalette = ReturnType<typeof playlistDetailPalette>;
