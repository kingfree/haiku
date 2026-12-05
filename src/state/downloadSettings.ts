import type { createSettings } from "./settings";
import { signal, resource, cleanup, effect } from "nsh";
import { LibraryService } from "haiku/native";
interface DirectoryProgress {
  running: boolean; total: number; completed: number; moved: number; errors: string[];
}


/** Coordinate download-directory migration and report its progress. */
export function downloadSettings(props: { settings: ReturnType<typeof createSettings>; initialDirectory?: string }) {
  const value = () => props.settings.value()!;
  const directory = signal(props.initialDirectory ?? value().downloadDir), naming = signal(value().downloadNaming);
  const error = signal("");
  const confirming = signal(!!props.initialDirectory), busy = signal(false);
  const progress = signal<DirectoryProgress>({ running: false, total: 0, completed: 0, moved: 0, errors: [] as string[] });
  const reported = signal(false);
  effect(() => {
    const core = props.settings.core();
    if (!core) return;
    progress.set(core.downloads.directorySnapshot() as DirectoryProgress);
    cleanup(core.downloads.onDirectoryChange(next => progress.set(next as DirectoryProgress)));
  });
  async function changeDirectory(mode: "move" | "keep") {
    const core = props.settings.core();
    if (!core) return;
    busy.set(true); error.set(""); reported.set(false);
    try {
      progress.set(await core.downloads.changeDirectory(directory(), mode) as DirectoryProgress);
      directory.set(value().downloadDir);
      confirming.set(false); reported.set(true);
    } catch (e) { error.set(String(e)); } finally { busy.set(false); }
  }
  const modes = [
    { value: "none", title: "不保存" }, { value: "embed", title: "嵌入音频" },
    { value: "sidecar", title: "独立文件" }, { value: "both", title: "嵌入与独立文件" },
  ];
  async function pickDirectory() {
    try {
      const folders = await LibraryService.pickFolders();
      if (folders[0]) {
        directory.set(folders[0]);
        confirming.set(true);
      }
      error.set("");
    } catch (e) { error.set(String(e)); }
  }
  return { value, directory, naming, error, confirming, busy, progress, reported, changeDirectory, modes, pickDirectory };
}

/** Projects download filenames with the same Rust formatter used to publish a file. */
export function downloadFilePreview(settings: ReturnType<typeof createSettings>) {
  return resource(() => {
    const s = settings.value();
    if (!s) return undefined;
    return JSON.stringify([s.downloadDir, s.downloadLayout, s.downloadNaming, s.downloadCoverMode, s.downloadLyricsMode, s.downloadQuality]);
  }, async () => await settings.core()!.downloads.filePreview() as {
    directory: string; folder: string; files: string[]; embedded: string[]; hasTrack: boolean;
  });
}
