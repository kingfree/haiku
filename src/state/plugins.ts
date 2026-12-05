import { cleanup, resource, signal } from "nsh";
import { Core } from "haiku/native";

export interface PluginField {
  label: string; type: string; required?: boolean; placeholder?: string; options?: string[]; value?: string | number | boolean;
}
export interface PluginParameter {
  key: string; label: string; target: "arg" | "object" | "context" | "args";
  index?: number; type?: string; default: string;
}
/** A declared background task as the descriptor lists it. */
export interface PluginTaskInfo {
  id: string; title: string; description: string; scheduleText: string;
  requires: "signedIn" | "always"; notify: "auto" | "never"; defaultEnabled: boolean; timeout: number;
}
/** A task of one source with its switch and last run (`core.sources.tasks`). */
export interface SourceTask {
  id: string; title: string; description: string; scheduleText: string; startup: boolean;
  enabled: boolean; running: boolean; failures: number;
  lastRun?: number | null; lastStatus?: "succeeded" | "failed" | "skipped" | "cancelled" | null;
  lastMessage?: string | null; lastTrigger?: "startup" | "manual" | null;
}
/** `core.plugins.onAutomation` events. */
export interface AutomationEvent {
  kind: "automation"; sourceId: string; pluginId: string; pluginName: string; taskId: string; title: string;
  trigger: "startup" | "manual"; notify: "auto" | "never";
  status: "started" | "succeeded" | "failed" | "skipped" | "cancelled";
  message?: string | null; detail?: string | null; paused?: boolean;
}
export interface PluginDescriptor {
  id: string; name: string; version: string; author?: string; description?: string; logo?: string;
  builtin: boolean; enabled: boolean; kind: string; capabilities: string[]; authMethods: string[];
  tasks?: PluginTaskInfo[];
  parameters?: Record<string, PluginParameter[]>;
  connection?: { identity?: string[]; fields: Record<string, PluginField> };
  auth?: {
    password?: { fields?: Record<string, PluginField> };
    qrcode?: { variants?: Record<string, string> };
    web?: { url: string; userAgent?: string };
  };
}
export interface SourceRecord {
  sourceId: string; pluginId: string; displayName?: string; enabled: boolean;
  needsLogin?: boolean; user?: { id?: string; name: string; avatar?: string }; connection?: Record<string, string>;
}
/** A source may have valid credentials even when its plugin supplies no user profile. */
export function isSignedInSource(source: SourceRecord, supportsLogin: boolean) {
  return !source.needsLogin && (!!source.user || !!source.connection || (supportsLogin && source.needsLogin === false));
}
export interface PluginSnapshot {
  packages: PluginDescriptor[]; sources: SourceRecord[]; errors: Record<string, unknown>;
}
/** Packages shown in "来源与插件" (scraper plugins are managed separately under metadata settings). */
export function sourcePackages(snapshot: PluginSnapshot) {
  return snapshot.packages.filter(pkg => pkg.kind !== "scraper");
}
/** Classifies installed source packages by their enabled, usable library connections. */
export function pluginConnectionGroups(snapshot: PluginSnapshot) {
  const connections = new Map<string, SourceRecord[]>();
  for (const source of snapshot.sources) {
    if (!source.enabled) continue;
    const group = connections.get(source.pluginId);
    if (group) group.push(source); else connections.set(source.pluginId, [source]);
  }
  const groups = ["已连接", "待连接", "已停用"].map(title => ({
    title, items: [] as { pkg: PluginDescriptor; note: string }[],
  }));
  for (const pkg of sourcePackages(snapshot)) {
    const usable = (connections.get(pkg.id) ?? []).filter(s => isSignedInSource(s, !!pkg.authMethods.length)
      || (!pkg.connection && !pkg.authMethods.length && !s.needsLogin));
    const group = !pkg.enabled ? groups[2] : usable.length ? groups[0] : groups[1];
    const note = pkg.enabled && usable.length ? usable.map(s => s.displayName || s.user?.name || s.sourceId).join("、")
      : "v" + pkg.version + " · " + group.title;
    group.items.push({ pkg, note });
  }
  return groups;
}
/** The signals mirror Rust commits; drafts and selection belong to the current surface. */
export function createPlugins() {
  const value = signal<PluginSnapshot>({ packages: [], sources: [], errors: {} });
  const error = signal(""), busy = signal(false);
  let stop: (() => void) | undefined;
  let closed = false;
  cleanup(() => { closed = true; stop?.(); });
  const core = resource(async () => {
    const c = await Core.open();
    if (closed) return c;
    stop = c.plugins.onChange(next => value.set(next as PluginSnapshot));
    value.set(await c.plugins.list() as PluginSnapshot);
    return c;
  });
  async function run<T>(work: (c: Core) => Promise<T>): Promise<T | undefined> {
    busy.set(true); error.set("");
    try { return await work(core() ?? await Core.open()); }
    catch (e) { error.set(String(e)); }
    finally { busy.set(false); }
  }
  return { value, error, busy, core, run };
}
export type PluginsState = ReturnType<typeof createPlugins>;

/** Display metadata for a stored track or entity, including sources that went offline. */
export function sourceIdentity(snapshot: PluginSnapshot, id: string) {
  const source = snapshot.sources.find(s => s.sourceId === id);
  const pkg = snapshot.packages.find(p => p.id === source?.pluginId);
  return { title: source?.displayName || pkg?.name || id, logo: pkg?.logo };
}
