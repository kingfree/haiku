import { cleanup, computed, effect, resource, signal, untracked } from "nsh";
import type { Core } from "haiku/native";
import { mirrorCollections, type Collection } from "./collections";
import type { HomeEntry, HomeTrack } from "./home";

type Reference = HomeEntry["to"]["reference"];
/** A source entity as projected by the native detail service. */
export type DetailInfo = {
  reference: Reference; title: string; cover?: string; creator?: string; subtitle?: string;
  description?: string; track_count?: number; year?: number; artists?: HomeTrack["artists"];
  extra?: { creatorAvatar?: string; playCount?: number };
};
type Page<T> = { items: T[]; next?: string | null; total?: number | null };
type Detail = { info: DetailInfo | null; tracks: Page<HomeTrack>; albums?: Page<DetailInfo>; canFavorite: boolean };

/** Owns a retained detail page's data, offline snapshot, cursor requests and source actions. */
export function createSourceDetail(props: { core: Core; reference: string; active: boolean; title?: string; cover?: string }) {
  const tracks = signal<HomeTrack[]>([]), albums = signal<DetailInfo[]>([]);
  const info = signal<DetailInfo | null>(null), total = signal<number | null>(null);
  const next = signal<string | null>(null), albumNext = signal<string | null>(null);
  const canFavorite = signal(false), busy = signal(false), error = signal("");
  const moreBusy = signal(false), moreError = signal(""), wantMore = signal(false);
  const collections = mirrorCollections(props.core);
  const identity = computed(() => {
    const [source, kind, id] = JSON.parse(props.reference) as string[];
    return { source, kind, id };
  });
  const isPlaylist = () => identity().kind === "playlist";
  let epoch = 0, refreshLease: string | undefined;
  let pendingPage: { cursor: string; page: Promise<Detail> } | undefined;

  function cancelRefresh() {
    if (refreshLease) props.core.sources.cancelFavoriteRefresh(refreshLease);
    refreshLease = undefined;
  }
  function invalidate() {
    epoch++;
    pendingPage = undefined;
    cancelRefresh();
    moreBusy.set(false);
    wantMore.set(false);
  }
  cleanup(invalidate);
  effect(() => { if (!props.active) invalidate(); });
  const valid = (version: number) => version === epoch && props.active;

  function showSnapshot(item: Collection, reference: Reference) {
    info.set({ reference, title: item.title, description: item.description,
      cover: item.cover, creator: item.sourceLabel, track_count: item.trackCount });
    tracks.set(props.core.collections.tracks(item.id) as HomeTrack[]);
    total.set(item.trackCount);
    next.set(null); albums.set([]); albumNext.set(null); canFavorite.set(true);
  }
  function recordPlaylist(detail: DetailInfo, count = detail.track_count) {
    const r = detail.reference;
    if (r.kind === "playlist") props.core.history.recordPlaylist({ kind: "remote", sourceId: r.source,
      id: r.id, title: detail.title, cover: detail.cover, trackCount: count ?? undefined });
  }

  const first = resource(() => props.active ? props.reference : undefined, async reference => {
    invalidate();
    const version = epoch;
    error.set(""); moreError.set("");
    const ref = identity(), { source, kind, id } = ref;
    const favorite = (props.core.collections.list() as Collection[]).find(
      p => kind === "playlist" && p.kind === "plugin" && p.sourceId === source && p.remoteId === id);
    if (favorite) {
      showSnapshot(favorite, ref);
      const lease = props.core.sources.beginFavoriteRefresh(reference);
      refreshLease = lease;
      try {
        await props.core.sources.refreshFavorite(lease);
        if (!valid(version)) return;
        const updated = (props.core.collections.list() as Collection[]).find(p => p.id === favorite.id);
        if (updated) showSnapshot(updated, ref);
      } catch {
        if (valid(version)) error.set("刷新失败，显示离线内容");
      } finally {
        props.core.sources.cancelFavoriteRefresh(lease);
        if (refreshLease === lease) refreshLease = undefined;
      }
      return;
    }
    const result = await props.core.sources.detail(reference, null) as Detail;
    if (!valid(version)) return;
    info.set(result.info ?? (props.title ? { reference: ref, title: props.title, cover: props.cover } : null));
    tracks.set(result.tracks.items); next.set(result.tracks.next ?? null);
    total.set(result.tracks.total ?? result.info?.track_count ?? null);
    albums.set(result.albums?.items ?? []); albumNext.set(result.albums?.next ?? null);
    canFavorite.set(result.canFavorite);
    if (result.info) recordPlaylist(result.info);
  });

  const favoriteId = () => {
    const r = info()?.reference;
    return r ? collections.collections().find(p => p.id === `favorite:${r.source}:${r.id}`)?.id : undefined;
  };
  async function setFavorite(value: boolean) {
    if (!value) cancelRefresh();
    await props.core.sources.favoritePlaylist(props.reference, value);
  }
  async function act(work: () => Promise<unknown>) {
    if (busy()) return;
    busy.set(true); error.set("");
    try { await work(); } catch (e) { error.set(String(e)); } finally { busy.set(false); }
  }
  function trackPage(cursor: string) {
    if (pendingPage?.cursor === cursor) return pendingPage.page;
    const page = props.core.sources.detail(props.reference, cursor) as Promise<Detail>;
    pendingPage = { cursor, page };
    return page;
  }
  async function loadMoreTracks() {
    const cursor = next(), version = epoch;
    if (!cursor || moreBusy() || busy()) return;
    moreBusy.set(true); moreError.set("");
    try {
      const result = await trackPage(cursor);
      if (!valid(version) || next() !== cursor) return;
      if (result.tracks.next === cursor) throw new Error("来源返回了重复的分页位置");
      tracks.set([...tracks(), ...result.tracks.items]); next.set(result.tracks.next ?? null);
    } catch (e) {
      if (valid(version)) moreError.set(String(e));
    } finally {
      if (valid(version)) { pendingPage = undefined; moreBusy.set(false); }
    }
  }
  effect(() => {
    if (wantMore() && props.active && next() && !first.loading() && !moreBusy() && !busy() && !moreError()) {
      wantMore.set(false);
      untracked(() => void loadMoreTracks());
    }
  });
  async function moreAlbums() {
    const cursor = albumNext(), version = epoch;
    if (!cursor) return;
    const page = await props.core.sources.artistAlbums(props.reference, cursor) as Page<DetailInfo>;
    if (!valid(version) || albumNext() !== cursor) return;
    if (page.next === cursor) throw new Error("来源返回了重复的分页位置");
    albums.set([...albums(), ...page.items]); albumNext.set(page.next ?? null);
  }
  async function allTracks() {
    const version = epoch, seen = new Set<string>();
    const all = [...tracks()];
    let cursor = next();
    try {
      while (cursor) {
        if (seen.has(cursor)) throw new Error("来源返回了重复的分页位置");
        seen.add(cursor);
        const page = await trackPage(cursor);
        if (!valid(version)) return [];
        all.push(...page.tracks.items);
        cursor = page.tracks.next ?? null;
      }
    } finally {
      if (valid(version)) pendingPage = undefined;
    }
    tracks.set(all); next.set(null); moreError.set(""); wantMore.set(false);
    return all;
  }
  async function play(shuffle: boolean, remember = false) {
    const version = epoch, detail = info(), all = await allTracks();
    if (!valid(version) || !all.length) return;
    await props.core.player.setMode(shuffle ? "shuffle" : "sequential");
    if (!valid(version)) return;
    await props.core.player.play(all, 0);
    if (remember && detail) recordPlaylist(detail, all.length);
  }
  return { info, tracks, albums, total, first, identity, isPlaylist, next, albumNext, canFavorite, favoriteId, setFavorite,
    busy, error, act, play, allTracks, moreBusy, moreError, loadMoreTracks, moreAlbums, requestMore: () => wantMore.set(true) };
}
