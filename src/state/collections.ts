import { cleanup, signal } from "nsh";
import type { Core } from "haiku/native";

/** Persisted summary of a liked, editable or mirrored playlist. */
export type Collection = {
  id: string; title: string; description: string; kind: "user" | "liked" | "plugin";
  position: number; trackCount: number; sourceId?: string; remoteId?: string; sourceLabel?: string;
  cover?: string; refreshedAt?: number;
};
/** Read-only TSX mirror. Mutations, ordering, identities and persistence remain in Rust. */
export function mirrorCollections(core: Core) {
  const collections = signal(core.collections.list() as Collection[]);
  const revision = signal(0);
  cleanup(core.collections.onChange((_change) => {
    collections.set(core.collections.list() as Collection[]);
    revision.update((value) => value + 1);
  }));
  return { collections, revision };
}

/** One liked-key subscription serves every visible row and the open song menu. */
export function likedTracks(core: Core) {
  const liked = signal(new Set(core.collections.likedKeys() as string[]));
  cleanup(core.collections.onLiked(keys => liked.set(new Set(keys as string[]))));
  return liked;
}
