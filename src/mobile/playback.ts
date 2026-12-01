import { cleanup, signal } from "nsh";
import type { Core } from "haiku/native";
import type { HomeTrack } from "../state/home";
import type { PlayerSnapshot } from "../state/core";
import { errorMessage, toast } from "../state/toasts";

type Snapshot = PlayerSnapshot & {
  mode: "sequential" | "repeatAll" | "repeatOne" | "shuffle";
  buffering: boolean; queueVersion: number; generation: number;
  error?: { message: string }; radio?: { error?: string };
};

/** The mini player, queue and full-screen transport share one low-frequency subscription. */
export function createMobilePlayback(core: Core) {
  const current = signal<HomeTrack | null>(null), playing = signal(false), buffering = signal(false);
  const mode = signal<Snapshot["mode"]>("sequential");
  const queue = signal<HomeTrack[]>([]), index = signal(-1), open = signal(false);
  let version = -1, generation = -1, lastError = "";
  function showError(message: string) {
    toast.show({ id: "mobile-playback-error", title: "播放失败", description: message, tone: "error" });
  }
  cleanup(core.player.onState(value => {
    const s = value as Snapshot;
    if (version !== s.queueVersion || index() !== s.index || generation !== s.generation) {
      current.set(s.current ?? null);
      if (!s.current) open.set(false);
      generation = s.generation;
    }
    if (version !== s.queueVersion) { queue.set(s.tracks); version = s.queueVersion; }
    index.set(s.index);
    mode.set(s.mode);
    playing.set(s.status === "playing");
    buffering.set(s.buffering || s.status === "loading");
    const message = s.error?.message || s.radio?.error || "";
    if (message && message !== lastError) showError(message);
    lastError = message;
  }));
  async function command(work: Promise<void>) {
    try { await work; } catch (e) {
      const message = errorMessage(e);
      if (message !== lastError) showError(message);
    }
  }
  return { core, current, playing, buffering, mode, queue, index, queueOpen: open, command };
}

/** Shell-owned playback controls and queue state. */
export type MobilePlayback = ReturnType<typeof createMobilePlayback>;
