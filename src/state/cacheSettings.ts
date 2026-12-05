import { resource, signal } from "nsh";
import { SettingsService } from "haiku/native";
/** Read and clear the online audio cache. */
export function cacheSettings() {
  const confirming = signal(false), busy = signal(false), error = signal("");
  const usage = resource(async () => await SettingsService.cacheUsage() as { usedBytes: number; entryCount: number });
  async function clear() {
    busy.set(true);
    try { await SettingsService.clearCache(); confirming.set(false); usage.refetch(); error.set(""); }
    catch (e) { error.set(`无法清理缓存：${String(e)}`); } finally { busy.set(false); }
  }
  return { confirming, busy, error, usage, clear };
}
