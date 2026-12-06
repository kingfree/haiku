import type { createSettings } from "./settings";
import { signal } from "nsh";
/** Built-in equalizer presets shared by playback controls and summaries. */
export const audioPresets = [
  { id: "flat", name: "平坦", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: "pop", name: "流行", gains: [-1, 0, 2, 3, 2, 0, -1, -1, 1, 2] },
  { id: "rock", name: "摇滚", gains: [4, 3, 1, -1, -2, 0, 2, 3, 4, 4] },
  { id: "jazz", name: "爵士", gains: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3] },
  { id: "classical", name: "古典", gains: [3, 2, 0, 0, 0, 0, -1, -1, -2, -3] },
  { id: "vocal", name: "人声", gains: [-2, -2, -1, 2, 4, 4, 3, 1, 0, -1] },
  { id: "bass", name: "低音增强", gains: [7, 6, 4, 2, 0, 0, 0, 0, 0, 0] },
  { id: "treble", name: "高音增强", gains: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6] },
];
/** Short labels under the faders; the unit sits once under the scale. */
export const bands = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
/** Maximum band gain in either direction, in decibels. */
export const EQ_RANGE = 12;
/** Format signed gains without negative zero. */
export const signed = (v: number, digits = 1) =>
  Math.abs(v) < 0.05 ? (0).toFixed(digits) : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)}`;
/** Edits and applies the equalizer and its saved presets. */
export function audioSettings(props: { settings: ReturnType<typeof createSettings> }) {
  const e = () => props.settings.value()!.audioEffects;
  const update = (patch: unknown) => void props.settings.update({ audioEffects: patch });
  const name = signal("");
  const saving = signal(false);
  const deleting = signal<string | null>(null);
  const allPresets = () => [...audioPresets, ...e().customPresets];
  const currentPreset = () => e().customPresets.find((p) => p.id === e().presetId);
  const savePreset = () => {
    const trimmed = name().trim();
    if (!trimmed) return;
    const id = `custom:${Date.now()}`;
    update({
      presetId: id,
      customPresets: [...e().customPresets, { id, name: trimmed, gains: [...e().bandGainsDb] }],
    });
    saving.set(false);
  };

  function select(id: string) {
    const preset = allPresets().find(p => p.id === id);
    if (preset) update({ presetId: id, bandGainsDb: preset.gains });
  }
  function overwrite() {
    const current = currentPreset();
    if (current) update({ customPresets: e().customPresets.map(p => p.id === current.id ? { ...p, gains: [...e().bandGainsDb] } : p) });
  }
  function setBand(i: number, value: number) {
    const gains = [...e().bandGainsDb];
    gains[i] = value;
    update({ bandGainsDb: gains, presetId: currentPreset()?.id ?? "" });
  }
  async function remove() {
    await props.settings.update({ audioEffects: {
      presetId: e().presetId === deleting() ? "" : e().presetId,
      customPresets: e().customPresets.filter(p => p.id !== deleting()),
    } });
    if (!props.settings.error()) deleting.set(null);
  }
  const reset = () => update({ bandGainsDb: Array(10).fill(0), presetId: "flat", autoPreamp: true, preampDb: 0, stereoWidth: 1, balance: 0, mono: false });
  return { e, update, name, saving, deleting, allPresets, currentPreset, savePreset, select, overwrite, setBand, remove, reset };
}
