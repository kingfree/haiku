import { cleanup, resource, signal } from "nsh";
import { Core } from "haiku/native";
/** Redacted diagnostics record returned by the host. */
export interface LogEntry { time: string; channel: string; level: string; source: string; session: number; message: string; detail?: string }
/** Stable identity for an expanded log row. */
export const entryKey = (e: LogEntry) => `${e.time}|${e.session}|${e.source}|${e.message.slice(0, 64)}`;

/** Returns the same build identification and bundled notices on both platforms. */
export const aboutInfo = () => Core.aboutInfo() as { version: string; framework: string; license: string; notices: string };
/** Maximum records returned in a host page. */
export const PAGE = 100;
/** Mirrors the selected redacted log stream and its paging/filter state. */
export function logViewer(props: { core: Core }) {
  const service = props.core.logs;
  const revision = signal(0), channel = signal(""), level = signal(""), source = signal(""), query = signal("");
  const limit = signal(PAGE), expanded = signal<Set<string>>(new Set());
  const confirming = signal(false), error = signal("");
  cleanup(service.onChange(() => revision.update((v) => v + 1)));
  const filter = () => ({ channel: channel(), level: level(), source: source(), query: query() });
  const filtered = () => !!(channel() || level() || source() || query());
  const refilter = (apply: () => void) => { apply(); limit.set(PAGE); };
  const result = resource(
    () => ({ revision: revision(), filter: filter(), limit: limit() }),
    async input => {
      const first = await service.page(input.filter, 0, PAGE) as { total: number; items: LogEntry[] };
      for (let offset = PAGE; offset < Math.min(first.total, input.limit); offset += PAGE) {
        const next = await service.page(input.filter, offset, PAGE) as typeof first;
        first.items.push(...next.items);
      }
      return first;
    },
  );
  // Keep the rows on screen while the next window of rows loads.
  let last: { total: number; items: LogEntry[] } = { total: 0, items: [] };
  const data = () => { const next = result() as typeof last | undefined; if (next) last = next; return last; };
  const loading = () => result.loading();
  async function act(action: () => Promise<unknown>) {
    try { await action(); error.set(""); } catch (e) { error.set(String(e)); }
  }
  return { service, channel, level, source, query, limit, expanded, confirming, error, filter, filtered, refilter, result, data, loading, act };
}

/** Selects a section of the shipped inventory using the headings from its generator. */
export function noticeText(section?: string) {
  const { notices } = aboutInfo();
  if (!section) return notices;
  const rust = notices.indexOf("Rust 依赖许可证清单");
  const iconoir = notices.indexOf("Iconoir icons — MIT");
  const undraw = notices.indexOf("unDraw illustrations");
  if (section === "rust") return notices.slice(rust, iconoir);
  if (section === "iconoir") return notices.slice(iconoir, undraw);
  return notices.slice(undraw);
}
