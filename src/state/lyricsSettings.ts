import type { createSettings } from "./settings";
import { signal } from "nsh";
import { lyricsProviders, type CustomLyricsProvider } from "./settings";
/** Edits provider definitions and their lookup order. */
export function lyricsSettings(props: { settings: ReturnType<typeof createSettings> }) {
  const settings = () => props.settings.value()!;
  const providers = () => lyricsProviders(settings());
  const editing = signal(false), id = signal(""), name = signal(""), url = signal("");
  const response = signal("text"), path = signal(""), headers = signal("{}"), error = signal("");
  const custom = (key: string) => settings().lyricsCustomProviders.find(p => p.id === key);
  function edit(provider?: CustomLyricsProvider) {
    id.set(provider?.id ?? ""); name.set(provider?.name ?? "");
    url.set(provider?.urlTemplate ?? ""); response.set(provider?.responseType ?? "text");
    path.set(provider?.jsonPath ?? "");
    headers.set(JSON.stringify(provider?.headers ?? {})); error.set(""); editing.set(true);
  }
  function move(key: string, offset: number) {
    const order = providers().map(p => p.id), index = order.indexOf(key);
    const target = index + offset;
    if (target < 0 || target >= order.length) return;
    order.splice(target, 0, ...order.splice(index, 1));
    void props.settings.update({ lyricsProviderOrder: order });
  }
  function moveEnabled(key: string, offset: number) {
    const order = providers().map(p => p.id);
    const enabled = order.filter(id => !settings().lyricsProvidersDisabled.includes(id));
    const enabledIndex = enabled.indexOf(key);
    const targetEnabled = enabled[enabledIndex + offset];
    if (enabledIndex < 0 || !targetEnabled) return;
    const from = order.indexOf(key), to = order.indexOf(targetEnabled);
    if (from < 0 || to < 0) return;
    [order[from], order[to]] = [order[to], order[from]];
    void props.settings.update({ lyricsProviderOrder: order });
  }
  async function save() {
    try {
      if (!name().trim()) throw new Error("请输入来源名称");
      const parsed = new URL(url().replace(/\{[^}]+\}/g, "value"));
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("URL 必须使用 HTTP 或 HTTPS");
      const values = JSON.parse(headers());
      if (!values || Array.isArray(values) || typeof values !== "object"
        || Object.values(values).some(v => typeof v !== "string")) {
        throw new Error("Headers 必须是字符串值的 JSON 对象");
      }
      const provider: CustomLyricsProvider = {
        id: id() || `custom:${Date.now()}`, name: name().trim(), urlTemplate: url().trim(),
        responseType: response(), jsonPath: path().trim(), headers: values,
      };
      const customProviders = settings().lyricsCustomProviders;
      await props.settings.update({ lyricsCustomProviders: id()
        ? customProviders.map(p => p.id === provider.id ? provider : p)
        : [...customProviders, provider] });
      if (!props.settings.error()) editing.set(false);
    } catch (e) { error.set(String(e)); }
  }
  async function remove(key: string) {
    await props.settings.update({
      lyricsCustomProviders: settings().lyricsCustomProviders.filter(p => p.id !== key),
      lyricsProviderOrder: settings().lyricsProviderOrder.filter(p => p !== key),
      lyricsProvidersDisabled: settings().lyricsProvidersDisabled.filter(p => p !== key),
    });
  }
  const enable = (key: string, enabled: boolean) => props.settings.update({ lyricsProvidersDisabled: enabled
    ? settings().lyricsProvidersDisabled.filter(id => id !== key) : [...settings().lyricsProvidersDisabled, key] });
  return { settings, providers, editing, id, name, url, response, path, headers, error, custom, edit, move, moveEnabled, save, remove, enable };
}
