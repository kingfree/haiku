import { cleanup, effect, signal } from "nsh";
import { errorMessage, toast } from "./toasts";
import { PluginService, type Core } from "haiku/native";
import type { AutomationEvent, PluginDescriptor, PluginsState, SourceRecord, SourceTask } from "./plugins";
/** Owns a cancellable plugin login session, including QR polling and SMS cooldown. */
export function sourceLogin(props: { state: PluginsState; initialPlugin: string; initialSource?: SourceRecord; initialMethod?: string; lockedPlugin?: boolean; onClose: () => void }) {
  const plugin = signal(props.initialPlugin), method = signal(props.initialMethod ?? ""), values = signal<Record<string, string>>(Object.fromEntries(
    Object.entries(props.initialSource?.connection ?? {}).filter(([, value]) => value !== "[REDACTED]")
  ));
  let session: string | null = null;
  const presentation = signal<Record<string, unknown>>({});
  const phone = signal(""), code = signal(""), cookie = signal(""), pageUrl = signal("");
  const cooldown = signal(0), variant = signal(""), qrStatus = signal(""), qrExpired = signal(false);
  let closed = false, generation = 0;
  const descriptor = () => props.state.value().packages.find(p => p.id === plugin());
  const activeMethod = () => method() || descriptor()?.authMethods[0] || "";
  const fields = () => descriptor()?.connection?.fields
    ?? descriptor()?.auth?.password?.fields ?? {};
  async function cancel() {
    generation++;
    const id = session; session = null;
    if (id) await props.state.core()?.sources.cancelLogin(id);
  }
  cleanup(() => { closed = true; void cancel(); });
  effect(() => {
    const count = cooldown();
    if (count > 0) {
      const timer = setTimeout(() => cooldown.set(Math.max(0, cooldown() - 1)), 1000);
      return () => clearTimeout(timer);
    }
  });
  async function step(action: string, input: unknown) {
    return props.state.run(async c => {
      let id = session;
      if (!id) {
        id = await c.sources.beginLogin(plugin());
        if (closed) { await c.sources.cancelLogin(id); return; }
        session = id;
      }
      const result = await c.sources.loginStep(id, action, input) as {
        done: boolean; result: Record<string, unknown>;
      };
      if (result.done) { session = null; props.onClose(); }
      return result;
    });
  }
  async function startQr() {
    await cancel();
    const revision = generation;
    qrExpired.set(false);
    qrStatus.set("正在生成二维码…");
    const start = await step("qrcode.start", variant() || Object.keys(descriptor()?.auth?.qrcode?.variants ?? {})[0] || "");
    if (!start || closed || revision !== generation) return;
    presentation.set(start.result); qrStatus.set("请使用手机扫码");
    while (!closed && revision === generation && session) {
      const poll = await step("qrcode.poll", null);
      if (closed || revision !== generation) return;
      if (!poll) { qrStatus.set("登录中断，请重试"); break; }
      if (poll.done) break;
      const status = String(poll.result.status);
      qrStatus.set(status === "scanned" ? "已扫描，请在手机上确认"
        : status === "expired" ? "二维码已过期，请刷新" : "请使用手机扫码");
      if (status === "expired") { qrExpired.set(true); break; }
    }
  }
  let qrKey = "";
  effect(() => {
    if (!descriptor() || descriptor()?.connection || activeMethod() !== "qrcode") return;
    const key = `${plugin()}:${variant() || Object.keys(descriptor()?.auth?.qrcode?.variants ?? {})[0] || ""}`;
    if (key !== qrKey) { qrKey = key; void startQr(); }
  });
  async function submit() {
    // Plugin connection and password handlers receive string values, including switch and choice fields.
    const input = Object.fromEntries(Object.entries(fields()).filter(([, field]) => field.value !== undefined)
      .map(([key, field]) => [key, String(field.value)]));
    Object.assign(input, values());
    if (descriptor()?.connection) {
      await props.state.run(async c => {
        const id = c.sources.beginConnection(); session = id;
        try { await c.sources.connect(plugin(), input, props.initialSource?.displayName ?? null, id); props.onClose(); }
        finally { await c.sources.cancelLogin(id); session = null; }
      });
    } else if (activeMethod() === "web") {
      const cookies = cookie().split(';').map(part => {
        const at = part.indexOf('=');
        return { name: part.slice(0, at).trim(), value: part.slice(at + 1).trim() };
      }).filter(part => part.name);
      await step("web", { url: pageUrl() || descriptor()?.auth?.web?.url, cookies });
    } else if (activeMethod() === "cookie") await step("cookie", cookie());
    else if (activeMethod() === "sms") await step("sms.verify", code());
    else await step("password", input);
  }
  const sendSms = () => step("sms.send", phone()).then(result => {
    if (result) cooldown.set(Number(result.result.cooldown ?? 60));
  });
  function selectMethod(id: string) {
    void cancel(); method.set(id); cooldown.set(0); presentation.set({}); qrKey = "";
  }
  return { plugin, method, values, presentation, phone, code, cookie, pageUrl, cooldown, variant, qrStatus, qrExpired, descriptor, activeMethod, fields, cancel, startQr, submit, sendSms, selectMethod };
}

/** Installs the package chosen by the system file picker. */
export async function pickPlugin(core: Core, kind: string) {
  const path = await PluginService.pickImport(kind);
  if (path) await core.plugins.importPackage(path);
}

/** Removes the package's instances before deleting the installed package. */
export async function deletePlugin(state: PluginsState, core: Core, id: string) {
  for (const s of state.value().sources.filter(s => s.pluginId === id)) await core.sources.remove(s.sourceId);
  await core.plugins.deletePackage(id);
}

/** Mirrors task execution for the selected source. */
export function sourceTasks(props: { state: PluginsState; source: SourceRecord | null; pkg?: PluginDescriptor }) {
  const tasks = signal<SourceTask[]>([]);
  const error = signal(""), toggling = signal(false);
  const sourceId = () => props.source?.sourceId ?? "";
  async function load() {
    const id = sourceId(), core = props.state.core();
    if (!id || !core) return;
    try {
      const next = await core.sources.tasks(id) as SourceTask[];
      if (id === sourceId()) { tasks.set(next); error.set(""); }
    } catch (e) { error.set(errorMessage(e)); }
  }
  effect(() => {
    const core = props.state.core();
    if (!sourceId() || !core) return;
    void load();
    return core.plugins.onAutomation((event: unknown) => {
      if ((event as AutomationEvent).sourceId === sourceId()) void load();
    });
  });
  cleanup(() => tasks.set([]));
  async function toggle(task: SourceTask, enabled: boolean) {
    const core = props.state.core();
    if (!core) return;
    toggling.set(true);
    try { tasks.set(await core.sources.setTaskEnabled(sourceId(), task.id, enabled) as SourceTask[]); error.set(""); }
    catch (e) { error.set(errorMessage(e)); }
    finally { toggling.set(false); }
  }
  function run(task: SourceTask) {
    const core = props.state.core();
    if (!core) return;
    const name = props.pkg?.name ?? "插件";
    const work = core.sources.runTask(sourceId(), task.id) as Promise<{ status: string; message?: string | null }>;
    void load();
    void toast.promise(work, {
      loading: `正在运行「${task.title}」…`,
      success: (r) => r.status === "skipped"
        ? { tone: "warning", title: `「${task.title}」已跳过`, description: r.message ?? undefined }
        : r.message
          ? { title: r.message, description: `${name} · ${task.title}` }
          : { title: `「${task.title}」已完成`, description: "没有需要处理的内容" },
      error: (e) => ({ title: `「${task.title}」运行失败`, description: errorMessage(e) }),
    }, `task:${sourceId()}:${task.id}`).catch(() => {}).finally(() => void load());
  }
  return { tasks, error, toggling, toggle, run };
}
