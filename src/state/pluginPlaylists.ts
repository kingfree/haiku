import { cleanup, computed, effect, signal, untracked } from "nsh";
import { PluginService, type Core } from "haiku/native";
import { mirrorCollections, type Collection } from "./collections";
import type { PluginSnapshot, SourceRecord } from "./plugins";
import type { DetailInfo } from "./sourceDetail";

/** A remote playlist with any metadata supplied by its local snapshot. */
export interface PluginPlaylistItem {
  key: string; sourceId: string; id: string; reference: string; title: string;
  cover?: string; owned?: boolean; trackCount?: number; creator?: string; creatorAvatar?: string;
  description?: string; subtitle?: string; playCount?: number; year?: number;
  offline: boolean; refreshedAt?: number;
  /** Desktop opens a local collection directly when it appears only in the local list. */
  localOnlyId?: string;
}

type PlaylistSource = {
  id: string; pluginId: string; title: string; logo?: string; needsLogin: boolean;
  user?: SourceRecord["user"]; hasRemote: boolean; signature: string;
};
const collectionSource = (p: Collection) => p.sourceId || p.sourceLabel || "plugin";

/** Enabled remote sources come first, followed by sources represented only by a saved collection. */
export function playlistSources(snapshot: PluginSnapshot | undefined, collections: readonly Collection[]) {
  const sources = new Map<string, PlaylistSource>();
  function add(id: string, source: SourceRecord | undefined, hasRemote: boolean, label?: string) {
    const pkg = snapshot?.packages.find(p => p.id === source?.pluginId);
    const needsLogin = !!source?.needsLogin;
    sources.set(id, { id, pluginId: source?.pluginId ?? id, title: source?.displayName || pkg?.name || label || id,
      logo: pkg?.logo, user: source?.user, hasRemote, needsLogin,
      signature: JSON.stringify([id, hasRemote, needsLogin, source?.user?.id, source?.user?.name, pkg?.version]) });
  }
  for (const source of snapshot?.sources ?? []) {
    const pkg = snapshot?.packages.find(p => p.id === source.pluginId);
    if (source.enabled && pkg?.enabled && pkg.capabilities.includes("me.playlists")) add(source.sourceId, source, true);
  }
  for (const p of collections) {
    const id = collectionSource(p);
    if (p.kind === "plugin" && !sources.has(id)) add(id, snapshot?.sources.find(s => s.sourceId === id), false, p.sourceLabel);
  }
  return [...sources.values()];
}

type RemoteEntity = DetailInfo & { id?: string; owned?: boolean };
function mergePlaylists(sourceId: string, remote: readonly RemoteEntity[], local: readonly Collection[]) {
  const saved = new Map(local.map(p => [p.remoteId || p.id, p]));
  const items = new Map<string, PluginPlaylistItem>();
  function append(id: string, entity?: RemoteEntity, collection?: Collection) {
    const reference = PluginService.reference(sourceId, "playlist", id);
    items.set(id, { key: reference, reference, sourceId, id, title: entity?.title || collection!.title,
      owned: entity?.owned ?? (entity ? undefined : false), cover: entity?.cover || collection?.cover,
      trackCount: entity?.track_count ?? collection?.trackCount, creator: entity?.creator, creatorAvatar: entity?.extra?.creatorAvatar,
      description: entity?.description || collection?.description, subtitle: entity?.subtitle, year: entity?.year,
      playCount: entity?.extra?.playCount, offline: !!collection, refreshedAt: collection?.refreshedAt,
      localOnlyId: entity ? undefined : collection?.id });
  }
  for (const entity of remote) {
    const id = entity.reference?.id ?? entity.id;
    if (id && entity.title) append(id, entity, saved.get(id));
  }
  for (const [id, collection] of saved) if (!items.has(id)) append(id, undefined, collection);
  return [...items.values()];
}

/** Ownership filters are available only when the source distinguishes both groups. */
export type PlaylistScope = "all" | "owned" | "saved";

/** Filters the merged list locally, preserving its order. */
export function filterPlaylists(items: PluginPlaylistItem[], keyword: string, scope: PlaylistScope) {
  const needle = keyword.trim().toLowerCase();
  if (!needle && scope === "all") return items;
  return items.filter(item => (scope === "all" || item.owned === (scope === "owned")) && (!needle ||
    [item.title, item.creator, item.description, item.subtitle].some(text => text?.toLowerCase().includes(needle))));
}

/** Counts ownership before applying the keyword or scope. */
export function playlistCounts(items: readonly PluginPlaylistItem[]) {
  let ownedCount = 0, savedCount = 0;
  for (const item of items) {
    if (item.owned === true) ownedCount++;
    if (item.owned === false) savedCount++;
  }
  return { total: items.length, ownedCount, savedCount, hasOwnershipSplit: ownedCount > 0 && savedCount > 0 };
}

type RemoteState = { signature: string; pending: boolean; items?: RemoteEntity[]; authRequired?: boolean; error?: string };

/** Retains each source's response while observing local collection edits independently. */
export function createPluginPlaylists(props: { core: Core; snapshot?: PluginSnapshot; sourceId?: string; active: boolean }, preloadAll = false) {
  const { collections } = mirrorCollections(props.core);
  const sources = computed(() => playlistSources(props.snapshot, collections()));
  const selection = signal("");
  const source = computed<PlaylistSource | undefined>(previous => {
    const available = sources(), selected = available.find(s => s.id === selection());
    if (props.sourceId !== undefined) return available.find(s => s.id === props.sourceId);
    // A disabled source can still be browsed later through its saved collections.
    if (previous?.hasRemote && previous.id === selected?.id && !selected.hasRemote) return available[0];
    return selected ?? available[0];
  });
  const sourceId = computed(() => source()?.id);
  const cache = new Map<string, RemoteState>();
  const revision = signal(0);
  cleanup(() => cache.clear());

  function load(s: PlaylistSource, force = false) {
    const old = cache.get(s.id);
    if (!s.hasRemote || s.needsLogin || (old?.signature === s.signature && (!force || old.pending))) return;
    const request: RemoteState = { signature: s.signature, pending: true, items: old?.signature === s.signature ? old.items : undefined };
    cache.set(s.id, request);
    revision.update(n => n + 1);
    function finish(result: Partial<RemoteState>) {
      if (cache.get(s.id) !== request) return;
      cache.set(s.id, { ...request, ...result, pending: false });
      revision.update(n => n + 1);
    }
    void props.core.sources.mePlaylists(s.id).then(raw => finish({ items: Array.isArray(raw) ? raw : [] })).catch(err => {
      const error = String(err);
      finish(/AUTH_REQUIRED|AUTH_EXPIRED|未登录|登录/i.test(error) ? { items: undefined, authRequired: true } : { error });
    });
  }
  effect(() => {
    const available = sources(), selected = source(), active = props.active;
    for (const [id, state] of cache) {
      if (!available.some(s => s.id === id && s.signature === state.signature)) cache.delete(id);
    }
    if (selected && selected.id !== untracked(selection)) selection.set(selected.id);
    if (active) for (const s of preloadAll ? available : selected ? [selected] : []) load(s);
  });
  const groups = computed(() => {
    revision();
    const local = new Map<string, Collection[]>();
    for (const p of collections()) {
      if (p.kind !== "plugin") continue;
      const id = collectionSource(p);
      if (!local.has(id)) local.set(id, []);
      local.get(id)!.push(p);
    }
    return sources().map(s => {
      const cached = cache.get(s.id);
      const state = cached?.signature === s.signature ? cached : undefined;
      return { ...s, items: mergePlaylists(s.id, state?.items ?? [], local.get(s.id) ?? []),
        loading: !!state?.pending && !state.items, refreshing: !!state?.pending && !!state.items,
        authRequired: s.needsLogin || !!state?.authRequired, error: state?.error };
    });
  });
  const current = computed(() => groups().find(g => g.id === source()?.id));
  return { collections, sources, groups, source, sourceId, selectSource: selection.set,
    items: () => current()?.items ?? [], loading: () => !!current()?.loading, refreshing: () => !!current()?.refreshing,
    authRequired: () => !!current()?.authRequired, error: () => current()?.error,
    refresh() { const selected = source(); if (selected) load(selected, true); } };
}
