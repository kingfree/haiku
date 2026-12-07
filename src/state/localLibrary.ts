import { cleanup, signal } from "nsh";
import { LibraryService, type Core } from "haiku/native";

export interface LibrarySnapshot {
  revision: number; scanning: boolean;
  progress: { scanned: number; total: number; current: string };
  report: { count: number; skipped: number; errors: string[]; cancelled: boolean };
}

/**
 * 本地曲库的根目录、扫描进度与操作。索引和扫描都在 Rust 里，这里只做订阅镜像：
 * 根目录来自 `roots.json`，扫描期间由 `onProgress` 推进度，扫完由 `onChanged` 推新索引。
 */
export function localLibrary(core: Core) {
  const snapshot = signal(core.library.snapshot() as LibrarySnapshot);
  const roots = signal(core.library.roots());
  const busy = signal(false);
  const error = signal("");
  const repairing = signal(false);
  const repaired = signal<{ checked: number; repaired: number } | null>(null);

  cleanup(core.library.onProgress(next => snapshot.set(next as LibrarySnapshot)));
  cleanup(core.library.onChanged(next => {
    snapshot.set(next as LibrarySnapshot);
    roots.set(core.library.roots());
  }));

  /** 一次操作只报一次错：失败原因由 Rust 给出，界面不做兜底猜测。 */
  async function act(work: () => Promise<unknown>) {
    busy.set(true); error.set("");
    try { await work(); } catch (e) { error.set(String(e)); } finally { busy.set(false); }
  }

  /** 选完文件夹立即扫描：用户加根目录的意图就是要看到里面的歌。 */
  async function addFolders() {
    const folders = await LibraryService.pickFolders();
    if (!folders.length) return;
    await act(async () => {
      await core.library.addRoots(folders);
      roots.set(core.library.roots());
      await core.library.scan();
    });
  }

  async function rescan() {
    await act(() => core.library.scan());
  }

  /** 移除根目录后必须重新扫描，索引才会不再包含它下面的曲目。 */
  async function removeRoot(root: string) {
    await act(async () => {
      await core.library.removeRoot(root);
      roots.set(core.library.roots());
      await core.library.scan();
    });
  }

  /** 修复整库标签编码：乱码文本还原成真实编码，保存为可重置的应用内覆盖。 */
  async function repairAll() {
    repairing.set(true); error.set("");
    try { repaired.set(await core.library.repairAllEncoding() as { checked: number; repaired: number }); }
    catch (e) { error.set(String(e)); }
    finally { repairing.set(false); }
  }

  return { snapshot, roots, busy, error, repairing, repaired, addFolders, rescan, removeRoot, repairAll, cancel: () => core.library.cancel() };
}
