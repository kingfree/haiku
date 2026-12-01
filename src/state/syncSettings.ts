import type { createSettings } from "./settings";
import { cleanup, effect, signal } from "nsh";
export interface SyncSnapshot {
  connected: boolean;
  username: string;
  busy: boolean;
  gistId: string;
  revision: string | number;
  lastSynced: number;
  error: string;
  paused: boolean;
  retryAt: number | null;
}

type Tone = "success" | "warning" | "destructive" | "muted";
/** Follows sync state and coordinates credentials and Gist actions. */
export function syncSettings(props: { settings: ReturnType<typeof createSettings> }) {
  const value = signal<SyncSnapshot | null>(null);
  const token = signal(""), gist = signal("");
  const pending = signal(false), error = signal(""), notice = signal("");
  const confirming = signal(false), rebinding = signal(false);
  const sync = () => props.settings.core()!.sync;
  effect(() => {
    const core = props.settings.core();
    if (!core) return;
    value.set(core.sync.snapshot() as SyncSnapshot);
    cleanup(core.sync.onChange(next => value.set(next as SyncSnapshot)));
  });
  const busy = () => pending() || !!value()?.busy;
  const connected = () => !!value()?.connected;
  const gistId = () => value()?.gistId ?? "";
  async function run(action: () => Promise<unknown>, message: string) {
    pending.set(true); error.set(""); notice.set("");
    try {
      await action();
      value.set(sync().snapshot() as SyncSnapshot);
      notice.set(message);
    } catch (e) {
      error.set(String(e));
    } finally {
      pending.set(false);
    }
  }

  const status = (): { tone: Tone; title: string } => {
    const v = value();
    if (!v?.connected) return { tone: "muted", title: "未连接 GitHub" };
    if (!v.gistId) return { tone: "warning", title: "尚未选择同步位置" };
    if (busy()) return { tone: "success", title: "正在同步…" };
    if (v.error) return { tone: "destructive", title: "同步失败" };
    if (v.paused) return { tone: "warning", title: "自动同步已暂停" };
    return { tone: "success", title: "同步已开启" };
  };

  const syncNow = () => run(() => sync().syncNow(), "同步完成。");
  const saveToken = () => run(async () => { try { await sync().setToken(token()); } finally { token.set(""); } }, "PAT 已保存。");
  const clearToken = () => run(async () => { await sync().clearToken(); token.set(""); }, "PAT 已清除，Gist 绑定保留。");
  const createGist = () => run(() => sync().createGist(), "私密 Gist 已创建。");
  const bindGist = () => run(async () => { await sync().bindGist(gist()); gist.set(""); rebinding.set(false); }, "Gist 已绑定并同步。");
  const disconnect = () => run(async () => {
    await sync().disconnect(); token.set(""); gist.set(""); rebinding.set(false); confirming.set(false);
  }, "已断开同步。");
  return { value, token, gist, busy, connected, gistId, error, notice, confirming, rebinding, status, syncNow, saveToken, clearToken, createGist, bindGist, disconnect };
}
