import { cleanup, signal } from "nsh";
import type { Core } from "haiku/native";
import type { HomeTrack } from "./home";
import { trackKey } from "./playback";

/** Remembered chapter and playback timestamp for a saved audiobook. */
export interface AudiobookProgress {
  track: HomeTrack;
  trackIndex?: number;
  position: number;
  duration?: number;
  updatedAt: number;
}

/** One source album persisted in the cross-plugin audiobook shelf. */
export interface AudiobookEntry {
  reference: string;
  sourceId: string;
  kind: string;
  id: string;
  title: string;
  subtitle?: string;
  cover?: string;
  trackCount?: number;
  addedAt: number;
  progress?: AudiobookProgress;
}

/** Read-only TSX mirror of Rust's audiobook store. */
export function mirrorAudiobooks(core: Core) {
  const items = signal(core.audiobooks.list() as AudiobookEntry[]);
  const revision = signal(0);
  cleanup(core.audiobooks.onChange(() => {
    items.set(core.audiobooks.list() as AudiobookEntry[]);
    revision.update(v => v + 1);
  }));
  const byReference = (reference: string) => items().find(item => item.reference === reference);
  const has = (reference: string) => items().some(item => item.reference === reference);
  return { items, revision, byReference, has };
}

/** Formats playback seconds as M:SS or H:MM:SS for long audiobook chapters. */
export function formatAudiobookTime(seconds: number) {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = hrs > 0 ? String(mins).padStart(2, "0") : String(mins);
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Formats an epoch millisecond timestamp as a short Chinese relative label. */
export function formatAudiobookUpdatedAt(epochMs: number, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - epochMs) / 60_000));
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`;
  const days = Math.floor(minutes / 1440);
  if (days < 30) return `${days} 天前`;
  return `${Math.floor(days / 30)} 个月前`;
}

/** Returns 0..1 chapter completion ratio when duration is known. */
export function chapterFraction(progress?: AudiobookProgress) {
  if (!progress) return 0;
  const duration = progress.duration ?? 0;
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.max(0, Math.min(1, progress.position / duration));
}

type DetailPage = {
  tracks: { items: HomeTrack[]; next?: string | null };
};

async function backfillFollowingChapters(core: Core, reference: string, targetTrack: HomeTrack) {
  const targetKey = trackKey(targetTrack);
  let cursor: string | null = null;
  const seen = new Set<string>();
  const following: HomeTrack[] = [];
  let found = false;
  let extraPagesAfterFind = 0;

  // Cap pagination so multi-thousand-episode books stay responsive while queuing upcoming chapters.
  for (let pageIndex = 0; pageIndex < 25; pageIndex++) {
    const page = await core.sources.detail(reference, cursor) as DetailPage;
    const current = (core.player.snapshot() as { current?: HomeTrack | null }).current;
    if (!current || trackKey(current) !== targetKey) return;

    const batch = page.tracks.items ?? [];
    if (!found) {
      const idx = batch.findIndex(t => trackKey(t) === targetKey);
      if (idx >= 0) {
        found = true;
        following.push(...batch.slice(idx + 1));
      }
    } else {
      following.push(...batch);
      extraPagesAfterFind += 1;
    }

    const nextCursor = page.tracks.next ?? null;
    if (!nextCursor || seen.has(nextCursor)) break;
    if (found && (following.length >= 20 || extraPagesAfterFind >= 1)) break;
    seen.add(nextCursor);
    cursor = nextCursor;
  }

  if (!following.length) return;
  const current = (core.player.snapshot() as { current?: HomeTrack | null }).current;
  if (!current || trackKey(current) !== targetKey) return;
  await core.player.replaceAfterCurrent(following);
}

/** Immediately resumes a saved audiobook at its remembered chapter and timestamp, then fills upcoming chapters. */
export async function resumeAudiobook(core: Core, book: AudiobookEntry) {
  await core.player.setMode("sequential");
  if (book.progress?.track) {
    const { track, position, trackIndex } = book.progress;
    await core.player.playAudiobook(book.reference, [track], 0, position, trackIndex ?? 0);
    void backfillFollowingChapters(core, book.reference, track).catch(() => {});
    return;
  }
  const first = await core.sources.detail(book.reference, null) as DetailPage;
  const tracks = first.tracks.items ?? [];
  if (!tracks.length) throw new Error("该有声书暂无可播放章节");
  await core.player.playAudiobook(book.reference, tracks, 0, 0, 0);
}

/** Starts or resumes a loaded album chapter list while binding the queue to its audiobook record. */
export async function playAudiobookTracks(
  core: Core,
  reference: string,
  tracks: HomeTrack[],
  index: number,
  position = 0,
  baseIndex = 0,
) {
  if (!tracks.length) return;
  await core.player.setMode("sequential");
  await core.player.playAudiobook(reference, tracks, index, position, baseIndex);
}
