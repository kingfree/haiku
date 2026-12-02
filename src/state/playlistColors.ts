import { computed, effect, signal } from "nsh";
import type { Core } from "haiku/native";
import type { PluginPlaylistItem } from "./pluginPlaylists";

type Sky = { light: { ink: string }; dark: { ink: string } };
const skies = new Map<string, Sky | null>();
const pending = new Map<string, Promise<Sky | null>>();

function load(core: Core, key: string, source: string, cover: string) {
  const existing = pending.get(key);
  if (existing) return existing;
  const request = core.coverSky(source, cover).then(raw => {
    const sky = raw as Sky | null;
    skies.set(key, sky);
    if (skies.size > 128) skies.delete(skies.keys().next().value!);
    return sky;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

/** Recycled cells synchronously pick up cached artwork colors, including known colorless covers. */
export function playlistCoverSky(core: Core, item: () => PluginPlaylistItem) {
  const key = computed(() => item().cover ? `${item().sourceId}\0${item().cover}` : "");
  const resolved = signal<{ key: string; sky: Sky | null }>();
  effect(() => {
    const id = key();
    if (!id) return;
    const cached = skies.get(id);
    if (cached !== undefined) {
      resolved.set({ key: id, sky: cached });
      return;
    }
    let current = true;
    void load(core, id, item().sourceId, item().cover!).then(sky => {
      if (current) resolved.set({ key: id, sky });
    }, () => { /* A failed extraction keeps the fallback and can be retried on the next visit. */ });
    return () => { current = false; };
  });
  return () => {
    const id = key(), result = resolved();
    return result?.key === id ? result.sky : skies.get(id) ?? null;
  };
}
