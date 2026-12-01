import { cleanup, signal } from "nsh";
import { PluginService, type Core } from "haiku/native";

type TrackIdentity = { source: string; id: string };

/** Encodes the player and collection identity of a track. */
export function trackKey(track: TrackIdentity) {
  return PluginService.reference(track.source, "track", track.id);
}

/** Follows the current track for the lifetime of the subscribing view. */
export function usePlayingKey(core: Core) {
  function key(snapshot: unknown) {
    const current = (snapshot as { current?: TrackIdentity } | null)?.current;
    return current ? trackKey(current) : "";
  }
  const playing = signal(key(core.player.snapshot()));
  cleanup(core.player.onState(snapshot => playing.set(key(snapshot))));
  return playing;
}

/** Play one track by inserting it after the current entry, keeping the rest of the queue. */
export async function playInserted(core: Core, track: unknown) {
  const s = core.player.snapshot() as { tracks?: unknown[]; index?: number };
  if (!s.tracks?.length || (s.index ?? -1) < 0) { await core.player.play([track], 0); return; }
  await core.player.playNext(track);
  await core.player.next();
}
