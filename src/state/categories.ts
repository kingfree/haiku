import { cleanup, resource, signal } from "nsh";
import type { Core } from "haiku/native";
import type { DetailInfo } from "./sourceDetail";

/** Category IDs are scoped to their source. Display order comes from the plugin. */
export type CategoryIndex = { groups: { title: string; items: { id: string; title: string }[] }[]; sorts?: { id: string; title: string }[] };

/** Both layouts page by the full source, category and sort identity. */
export function categoryPlaylists(core: Core, identity: () => string | undefined) {
  const items = signal<DetailInfo[]>([]), total = signal<number | null>(null), next = signal<string | null>(null);
  const busy = signal(false), moreError = signal("");
  let version = 0;
  cleanup(() => version++);
  async function read(key: string, cursor: string | null, generation: number) {
    const [source, id, sort] = JSON.parse(key) as string[];
    const page = await core.sources.categoryPlaylists(source, id, sort || null, cursor) as { items: DetailInfo[]; next?: string; total?: number };
    if (version !== generation || key !== identity()) return;
    if (cursor && page.next === cursor) throw new Error("来源返回了重复的分页位置");
    items.set(cursor ? [...items(), ...page.items] : page.items); next.set(page.next ?? null);
    if (page.total != null) total.set(page.total);
  }
  const first = resource(identity, key => {
    next.set(null); items.set([]); total.set(null); moreError.set(""); busy.set(false);
    return read(key, null, ++version);
  });
  async function more() {
    const key = identity(), cursor = next(), generation = version;
    if (!key || !cursor || busy()) return;
    busy.set(true); moreError.set("");
    try { await read(key, cursor, generation); }
    catch (e) { if (generation === version && key === identity()) moreError.set(String(e)); }
    finally { if (generation === version) busy.set(false); }
  }
  return { items, total, next, first, busy, moreError, more };
}
