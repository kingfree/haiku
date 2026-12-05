import { cleanup, computed, effect, resource, signal, untracked } from "nsh";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "./plugins";
/** Search types and their labels in display order. */
export const searchKinds = [
  {id:"track",label:"曲目"}, {id:"album",label:"专辑"}, {id:"artist",label:"歌手"},
  {id:"playlist",label:"歌单"}, {id:"program",label:"节目"},
] as const;
/** SDK entity kinds supported by the search workspace. */
export type SearchKind = typeof searchKinds[number]["id"];
/** A submitted query opened from another screen. */
export interface SearchRequest { query: string; source?: string; kind?: SearchKind }
/** A single plugin page with its opaque continuation cursor. */
export interface SearchPageResult { items: any[]; next?: string | null; total?: number | null }
/** Native command-palette preview grouped by source. */
export interface SearchPreview { source: string; title: string; tracks: any[]; playlists: any[]; errors: string[] }
/** Resolves supported search types independently for each enabled source. */
export function searchableSources(snapshot: PluginSnapshot) {
  return snapshot.sources.filter(s => s.enabled).flatMap(s => {
    const pkg = snapshot.packages.find(p => p.id===s.pluginId && p.enabled);
    const kinds = searchKinds.filter(k => pkg?.capabilities.includes(`search.${k.id}`));
    return pkg && kinds.length ? [{...s,title:s.displayName || pkg.name,kinds}] : [];
  });
}
/** Source highlight markup (`<em>…</em>`) split into plain and matched runs; other tags are dropped. */
export function highlightRuns(text: string, keyword?: string): { text: string; match: boolean }[] {
  const runs: { text: string; match: boolean }[] = [];
  const pattern = /<em>([\s\S]*?)<\/em>/gi;
  let at = 0;
  const plain = (s: string) => s.replace(/<\/?[a-z][^>]*>/gi, "");
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    if (m.index > at) runs.push({ text: plain(text.slice(at, m.index)), match: false });
    runs.push({ text: plain(m[1]), match: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) runs.push({ text: plain(text.slice(at)), match: false });
  if (keyword && !runs.some(run => run.match)) {
    const value = runs.map(run => run.text).join("");
    const literal = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return value.split(new RegExp(`(${literal})`, "gi"))
      .map((text, i) => ({ text, match: i % 2 === 1 })).filter(run => run.text);
  }
  return runs.filter((r) => r.text);
}
/** Drops source markup before using result text outside the search list. */
export const stripHighlight = (text: string) => highlightRuns(text).map((r) => r.text).join("");

function entityArtists(entity: any): string {
  return (entity.artists ?? [])
    .map((a: string | { name: string }) => (typeof a === "string" ? a : a.name))
    .filter(Boolean)
    .join(" / ");
}

/** Describes a result using the metadata appropriate to its entity type. */
export function entitySubtitle(entity: any, kind: SearchKind): string {
  const artists = entityArtists(entity);
  if (kind === "album") return artists || entity.subtitle || entity.description || "";
  if (kind === "playlist") return entity.creator || entity.subtitle || entity.description || "";
  if (kind === "program") return entity.host || entity.creator || entity.subtitle || entity.description || "";
  return entity.subtitle || entity.description || artists || "";
}

/** Formats count and year metadata supplied by a search source. */
export function entityMetadata(entity: any): string {
  return [
    entity.track_count != null ? `${entity.track_count} 首` : null,
    entity.episode_count != null ? `${entity.episode_count} 期` : null,
    entity.year != null ? String(entity.year) : null,
  ].filter(Boolean).join(" · ");
}

/** Selects the placeholder glyph for a search result without artwork. */
export function entityFallbackIcon(kind: SearchKind) {
  if (kind === "artist") return "user";
  if (kind === "playlist") return "playlist";
  if (kind === "program") return "radio";
  return "music";
}

/** Owns submitted queries, source preferences, history and cursor pages for one search workspace. */
export function createSearch(props: { core: Core; snapshot: PluginSnapshot; active: boolean; retainOnRefresh?: boolean; allSources?: boolean; tracksOnly?: boolean; request?: SearchRequest }) {
  const query = signal(props.request?.query ?? "");
  const kind = signal<SearchKind>(props.request?.kind ?? "track");
  const saved = props.core.settings.get() as { searchSourceId?: string };
  const source = signal(props.request?.source ?? (props.allSources ? "" : saved.searchSourceId ?? ""));
  const note = signal("");
  const results = signal<any[]>([]);
  const next = signal<string | null>(null);
  const error = signal("");
  const sourceError = signal("");
  const moreBusy = signal(false);
  const wantMore = signal(false);
  const cancelled = signal(false);
  const readHistory = () => (props.core.history.list() as { searches: string[] }).searches;
  const histories = signal(readHistory());
  const stopHistory = props.core.history.onChange(() => histories.set(readHistory()));

  const available = computed(() => searchableSources(props.snapshot).filter(s => !props.tracksOnly || s.kinds.some(k => k.id === "track")));
  const groups = signal<{ id: string; title: string; items: any[]; error?: string }[]>([]);
  const sourceOptions = computed(() => available().map(s => ({
    id: s.sourceId, title: s.title, logo: props.snapshot.packages.find(p => p.id === s.pluginId)?.logo,
  })));
  const types = computed(() => {
    const supported = !source() && props.allSources
      ? searchKinds.filter(k => available().some(s => s.kinds.some(type => type.id === k.id)))
      : available().find(s => s.sourceId === source())?.kinds ?? [];
    return props.tracksOnly ? supported.filter(k => k.id === "track") : supported;
  });
  let epoch = 0;
  let closed = false;
  cleanup(() => {
    closed = true;
    epoch++;
    stopHistory();
  });

  effect(() => {
    const sources = available();
    if (!sources.some((s) => s.sourceId === source())) source.set(props.allSources ? "" : sources[0]?.sourceId ?? "");
    const supported = types();
    if (supported.length && !supported.some((t) => t.id === kind())) kind.set(supported[0].id);
  });

  effect(() => {
    const request = props.request;
    if (request) {
      cancelled.set(false);
      query.set(request.query);
      if (request.source) source.set(request.source);
      if (request.kind) kind.set(request.kind);
    }
  });

  const identity = () =>
    props.active && query().trim() && types().some(t => t.id === kind()) && !cancelled()
      ? JSON.stringify([source(), kind(), query().trim(), !source() ? available().filter(s => s.kinds.some(k => k.id === kind())).map(s => s.sourceId) : null])
      : undefined;

  const first = resource(identity, async (key, { refetching }) => {
    const version = ++epoch;
    if (!refetching || !props.retainOnRefresh) { results.set([]); next.set(null); }
    error.set("");
    moreBusy.set(false);
    wantMore.set(false);
    const [s, k, q, ids] = JSON.parse(key);
    if (props.allSources && !s) {
      if (!refetching) groups.set([]);
      const batch = await Promise.all((ids as string[]).map(async id => {
        const title = available().find(p => p.sourceId === id)?.title ?? id;
        try {
          const page = await props.core.sources.search(id, k, q, null) as SearchPageResult;
          return { id, title, items: page.items.slice(0, 2) };
        } catch (e) { return { id, title, items: [], error: String(e) }; }
      }));
      if (!closed && version === epoch && identity() === key) groups.set(batch);
      return;
    }
    const page = (await props.core.sources.search(s, k, q, null)) as SearchPageResult;
    if (closed || version !== epoch || identity() !== key) return;
    results.set(page.items);
    next.set(page.next ?? null);
  });

  function resetResults() {
    epoch++;
    groups.set([]);
    cancelled.set(false);
    results.set([]);
    next.set(null);
    error.set("");
    note.set("");
    moreBusy.set(false);
    wantMore.set(false);
  }

  function changeQuery(value: string) {
    resetResults();
    query.set(value);
  }

  function submit(value = query()) {
    const q = value.trim();
    const repeat = q === query().trim() && !!identity();
    changeQuery(q);
    if (q) props.core.history.search(q);
    if (repeat) first.refetch();
  }

  function cancelSearch() {
    epoch++;
    cancelled.set(true);
    moreBusy.set(false);
    wantMore.set(false);
  }

  function switchKind(nextKind: SearchKind) {
    if (kind() === nextKind) return;
    resetResults();
    kind.set(nextKind);
  }

  function retry() {
    cancelled.set(false);
    error.set("");
    first.refetch();
  }

  async function saveSource(value: string) {
    sourceError.set("");
    try {
      await props.core.settings.update({ searchSourceId: value });
    } catch (e) {
      if (!closed && value === source()) sourceError.set(String(e));
    }
  }

  function selectSource(value: string) {
    if (value === source()) return;
    resetResults();
    source.set(value);
    if (!props.allSources) return saveSource(value);
  }

  async function more() {
    const key = identity();
    const version = epoch;
    const cursor = next();
    if (!key || !cursor || moreBusy()) return;
    moreBusy.set(true);
    error.set("");
    try {
      const [s, k, q] = JSON.parse(key);
      const page = (await props.core.sources.search(s, k, q, cursor)) as SearchPageResult;
      if (closed || version !== epoch || identity() !== key) return;
      if (page.next === cursor) throw new Error("来源返回了重复的分页位置");
      results.set([...results(), ...page.items]);
      next.set(page.next ?? null);
    } catch (e) {
      if (!closed && version === epoch && identity() === key) error.set(String(e));
    } finally {
      if (!closed && version === epoch && identity() === key) moreBusy.set(false);
    }
  }

  effect(() => {
    if (wantMore() && props.active && !!next() && !first.loading() && !moreBusy() && !error() && !cancelled()) {
      wantMore.set(false);
      untracked(() => void more());
    }
  });

  return { groups, query, kind, source, available, types, sourceOptions, identity, results, next, error, note, moreBusy, cancelled,
    first, histories, submit, changeQuery, retry, cancelSearch, switchKind, selectSource, more, sourceError,
    retrySource: () => saveSource(source()),
    requestMore: () => wantMore.set(true),
    removeHistory: (q: string) => props.core.history.remove("searches", q),
    clearHistory: () => props.core.history.clear("searches"),
  };
}
