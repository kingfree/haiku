import { cleanup, computed, effect, resource, signal, untracked } from "nsh";
import { PluginService, type Core } from "haiku/native";
import type { PluginSnapshot } from "./plugins";

/** A recommendation shortcut supplied by a music source. */
export type HomeEntry = {
  title:string;cover?:string;
  to:{reference:{source:string;kind:string;id:string}};
};

const entryTypes = new Map([
  ["playlist", "歌单"], ["radio", "电台"], ["album", "专辑"], ["toplist", "榜单"], ["program", "节目"],
]);

/** Returns the display type for entries that can start playback. */
export function playableEntryType(entry: HomeEntry) {
  return entryTypes.get(entry.to.reference.kind);
}

/** Starts a station or plays every page of a collection in source order. */
export async function playHomeEntry(core: Core, entry: HomeEntry) {
  const ref = entry.to.reference;
  if (ref.kind === "radio") {
    await core.player.startRadio(ref.source, ref.id);
    return;
  }

  const reference = PluginService.reference(ref.source, ref.kind, ref.id);
  const tracks: HomeTrack[] = [], seen = new Set<string>();
  let cursor: string | null = null;
  let info: { title?: string; cover?: string } | undefined;
  do {
    const page = await core.sources.detail(reference, cursor) as {
      info?: typeof info; tracks?: { items?: HomeTrack[]; next?: string | null };
    };
    info ??= page.info;
    tracks.push(...(page.tracks?.items ?? []));
    cursor = page.tracks?.next ?? null;
    if (cursor && seen.has(cursor)) throw new Error("来源返回了重复的分页位置");
    if (cursor) seen.add(cursor);
  } while (cursor);

  if (!tracks.length) throw new Error("此列表暂无可播放曲目");
  await core.player.setMode("sequential");
  await core.player.play(tracks, 0);
  if (ref.kind === "playlist") core.history.recordPlaylist({
    kind: "remote", sourceId: ref.source, id: ref.id, title: info?.title ?? entry.title,
    cover: info?.cover ?? entry.cover, trackCount: tracks.length,
  });
}

/** A playable song as projected by the native discovery service. */
export type HomeTrack = {
  source: string; id: string; title: string; cover?: string | null;
  artists: (string | { name: string })[]; quality?: string[] | null;
};

/** Formats a song's artist credit in the order supplied by the source. */
export function artistCredit(artists: HomeTrack["artists"]): string {
  return artists.map(artist => typeof artist === "string" ? artist : artist.name).join(" / ") || "未知艺术家";
}

/** A shelf keeps the source's playback order across visual rows. */
export type HomeShelf = {
  id: string; title: string; kind: string; items: any[]; entries: HomeEntry[];
  more?: any; layout?: "feed";
};
type HomeFeed = { shelves: HomeShelf[]; cached: boolean; fallbackCover?: string; next?: string | null };
type SourceProps = { core: Core; snapshot: PluginSnapshot };

/** The same card identity is retained when a continuation page is appended. */
export type FeedItem = { key: string; kind: string; item: any; shelf: HomeShelf; index: number };
const cards = new WeakMap<HomeShelf, FeedItem[]>();

/** Projects a shelf once for recycled desktop and mobile cells. */
export function shelfItems(shelf: HomeShelf): FeedItem[] {
  const previous = cards.get(shelf);
  if (previous) return previous;
  const items = shelf.kind === "entries" ? shelf.entries : shelf.items;
  const result = items.map((item, index) => ({
    key: `${shelf.id}:${index}`, kind: shelf.kind, item, shelf, index,
  }));
  cards.set(shelf, result);
  return result;
}

/** A whole horizontal shelf or one bounded row of the waterfall. */
export type HomeSection = HomeShelf & { continued: boolean; feed?: FeedItem[] };

/** Packs adjacent feed shelves across page boundaries, retaining source order. */
export function sectionRows(shelves: HomeShelf[], columns: number): HomeSection[] {
  const rows: HomeSection[] = [];
  for (const shelf of shelves) {
    if (shelf.layout === "feed") {
      for (const item of shelfItems(shelf)) {
        const previous = rows[rows.length - 1];
        if (previous?.feed && previous.title === shelf.title && previous.feed.length < columns)
          previous.feed.push(item);
        else rows.push({ ...shelf, id: item.key, continued: previous?.title === shelf.title, feed: [item] });
      }
    } else {
      const previous = rows[rows.length - 1];
      rows.push({ ...shelf, continued: !previous?.feed && previous?.title === shelf.title });
    }
  }
  return rows;
}

function sameRow(a: HomeSection, b: HomeSection) {
  return a.title === b.title && a.continued === b.continued && a.kind === b.kind &&
    a.items === b.items && a.entries === b.entries && a.more === b.more &&
    (a.feed === b.feed || !!a.feed && !!b.feed && a.feed.length === b.feed.length &&
      a.feed.every((item, i) => item === b.feed![i]));
}

/** Keeps unchanged cells across appends and puts the shelves preceding a waterfall in the header. */
export function createHomeSections(shelves: () => HomeShelf[], columns: () => number) {
  let previous = new Map<string, HomeSection>();
  const rows = computed(() => {
    const next = new Map<string, HomeSection>();
    const result = sectionRows(shelves(), columns()).map(row => {
      const old = previous.get(row.id);
      const kept = old && sameRow(old, row) ? old : row;
      next.set(row.id, kept);
      return kept;
    });
    previous = next;
    return result;
  });
  const lead = computed(() => {
    const all = rows(), firstFeed = all.findIndex(row => !!row.feed);
    return firstFeed > 0 ? all.slice(0, firstFeed) : [];
  });
  const rest = computed(() => lead().length ? rows().slice(lead().length) : rows());
  return { rows, lead, rest };
}

/** Starts at the tapped song with the source's entire shelf as its queue. */
export function playFeedTrack(core: Core, entry: FeedItem) {
  return core.player.play(entry.shelf.items, entry.index);
}

/** Restores a page's preferred source and follows enabled plugin capabilities. */
export function useSource(props: SourceProps, capability: string | undefined, key: string) {
  const selected = signal<string>((props.core.settings.get() as Record<string, string>)[key] ?? "");
  const available = computed(() => props.snapshot.sources.filter(s => s.enabled).flatMap(source => {
    const pkg = props.snapshot.packages.find(p => p.id === source.pluginId && p.enabled);
    if (!pkg) return [];
    const supported = capability ? pkg.capabilities.includes(capability) : pkg.kind === "library" ||
      pkg.capabilities.some(c => c === "home" || c === "categories.list" || c === "me.playlists" || c.startsWith("search."));
    return supported ? [{ id: source.sourceId, title: source.displayName || pkg.name, logo: pkg.logo, caps: pkg.capabilities }] : [];
  }));
  effect(() => {
    if (props.snapshot.packages.length && !available().some(s => s.id === selected()))
      selected.set(available()[0]?.id ?? "");
  });
  async function select(id: string) {
    selected.set(id);
    await props.core.settings.update({ [key]: id });
  }
  return { selected, available, select };
}

/** Owns first-page refresh and cursor requests. Each layout counts its own virtual rows. */
export function createHome(props: SourceProps & { active: boolean }, rowCount: (shelves: HomeShelf[]) => number,
  resetScroll: () => void, options?: { retainOnRefresh: boolean; source?: ReturnType<typeof useSource> }) {
  const source = options?.source ?? useSource(props, "home", "homeSourceId");
  const feeds = signal<Record<string, HomeFeed>>({});
  const errors = signal<Record<string, string>>({});
  const current = () => feeds()[source.selected()];
  const error = () => errors()[source.selected()] ?? "";
  const revision = signal(0), visited = signal(false), refreshing = signal(false);
  const loadingMore = signal(false), moreError = signal(""), wantMore = signal(false);
  let generation = 0, lastRefresh = 0;
  let ahead: { cursor: string; page: Promise<HomeFeed> } | undefined;
  cleanup(() => { generation++; });
  effect(() => { if (props.active) visited.set(true); });
  const identity = () => visited() && source.available().some(s => s.id === source.selected() && s.caps.includes("home")) ? JSON.stringify([source.selected(), revision()]) : undefined;
  const home = resource(identity, async key => {
    const [id, refresh] = JSON.parse(key) as [string, number];
    const force = refresh !== lastRefresh;
    lastRefresh = refresh;
    const version = ++generation;
    const valid = () => version === generation && identity() === key;
    ahead = undefined;
    loadingMore.set(false);
    moreError.set("");
    wantMore.set(false);
    refreshing.set(force);
    const previous = feeds()[id];
    if (!force && previous && !previous.cached) return;
    errors.set({ ...errors(), [id]: "" });
    if (force && !options?.retainOnRefresh) {
      const { [id]: removed, ...rest } = feeds();
      feeds.set(rest);
      resetScroll();
    }
    try {
      const first = await props.core.sources.home(id, force) as HomeFeed;
      if (!valid()) return;
      if (force) wantMore.set(false);
      feeds.set({ ...feeds(), [id]: first });
      if (first.cached) {
        const fresh = await props.core.sources.home(id, true) as HomeFeed;
        if (valid()) feeds.set({ ...feeds(), [id]: fresh });
      }
    } catch (e) {
      if (valid()) {
        if (previous && !feeds()[id]) feeds.set({ ...feeds(), [id]: previous });
        errors.set({ ...errors(), [id]: String(e) });
      }
    } finally {
      if (valid()) refreshing.set(false);
    }
  });

  function prefetch(id: string, cursor: string) {
    if (ahead?.cursor !== cursor) {
      const page = props.core.sources.homePage(id, cursor) as Promise<HomeFeed>;
      ahead = { cursor, page };
      // A failed speculative request is retried when scrolling actually needs the page.
      page.catch(() => { if (ahead?.page === page) ahead = undefined; });
    }
    return ahead.page;
  }
  effect(() => {
    const feed = current();
    if (props.active && feed?.next && !feed.cached && !home.loading() && !moreError())
      void prefetch(source.selected(), feed.next);
  });
  async function more() {
    const id = source.selected(), feed = current(), version = generation;
    if (!props.active || !feed?.next || feed.cached || loadingMore() || home.loading()) return;
    const valid = () => version === generation && id === source.selected() && current() === feed;
    loadingMore.set(true);
    moreError.set("");
    let cursor: string | null = feed.next, shelves = feed.shelves;
    const seen = new Set(shelves.map(s => s.id)), cursors = new Set<string>();
    const before = rowCount(shelves);
    try {
      // A partial grid row or an empty provider page does not rearm native load-more.
      for (let batch = 0; cursor && batch < 8; batch++) {
        cursors.add(cursor);
        const page = await prefetch(id, cursor);
        if (!valid()) return;
        if (page.next && cursors.has(page.next)) throw new Error("来源返回了重复的分页位置");
        const added = page.shelves.filter(s => {
          if (seen.has(s.id)) return false;
          seen.add(s.id);
          return true;
        });
        shelves = [...shelves, ...added];
        cursor = page.next ?? null;
        if (rowCount(shelves) > before) break;
      }
      feeds.set({ ...feeds(), [id]: { ...feed, shelves, next: cursor } });
    } catch (e) {
      if (valid()) {
        moreError.set(String(e));
        if (shelves !== feed.shelves) feeds.set({ ...feeds(), [id]: { ...feed, shelves, next: cursor } });
      }
    } finally {
      if (version === generation) loadingMore.set(false);
    }
  }
  effect(() => {
    const feed = current();
    if (wantMore() && props.active && feed?.next && !feed.cached && !home.loading() && !loadingMore() && !moreError()) {
      wantMore.set(false);
      untracked(() => void more());
    }
  });
  async function select(id: string) {
    wantMore.set(false);
    resetScroll();
    await source.select(id);
  }
  return {
    state: { ...source, select }, current, error, loading: home.loading, refreshing,
    refresh: () => revision.update(n => n + 1), more, loadingMore, moreError,
    requestMore: () => wantMore.set(true),
  };
}
