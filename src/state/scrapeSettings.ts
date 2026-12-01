import type { createSettings } from "./settings";
import type { PluginsState } from "./plugins";
/** Order and enable metadata candidates from installed sources. */
export function scrapeSettings(props: { settings: ReturnType<typeof createSettings>; plugins: PluginsState }) {
  const value = () => props.settings.value()!;
  const disabled = () => value().scrapersDisabled ?? [];
  const order = () => value().scraperOrder ?? [];
  const sources = () => props.plugins.value().sources.filter(s => props.plugins.value().packages.some(
    p => p.id === s.pluginId && (p.capabilities.includes("scrape.search") ||
      value().scrapeUseMusicPlugins && p.capabilities.includes("search.track"))))
    .sort((a, b) => {
      const at = (id: string) => order().includes(id) ? order().indexOf(id) : 999;
      return at(a.sourceId) - at(b.sourceId);
    });
  function move(id: string, delta: number) {
    const ids = sources().map(s => s.sourceId), from = ids.indexOf(id), to = from + delta;
    if (to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    void props.settings.update({ scraperOrder: ids });
  }
  const enable = (id: string, on: boolean) => props.settings.update({ scrapersDisabled: on
    ? disabled().filter(current => current !== id) : [...disabled(), id] });
  return { value, disabled, sources, move, enable };
}
