import { lyricsSettings } from "../state/lyricsSettings";
import { cleanup, effect, platform, signal, Text, token, View } from "nsh";
import { isAvailable as desktopAvailable } from "nsh/desktop";
import { DesktopLyricsSettings } from "./DesktopLyricsSettings";
import { Button } from "../ui/Button";
import { ColorPickerButton, ColorPresets } from "../ui/ColorControls";
import { Field } from "../ui/LibraryControls";
import {
  SettingCardBlock,
  SettingRow,
  SettingSection,
  SettingSelectRow,
  SettingSwitch,
  SettingSwitchRow,
} from "../ui/SettingsControls";
import {
  type AsrModelId,
  type AsrModelsStatus,
  type AsrModelStatus,
  type createSettings,
} from "../state/settings";

const aiModels: { value: AsrModelId; title: string }[] = [
  { value: "sensevoice", title: "SenseVoice Small（轻量极速）" },
  { value: "qwen3", title: "Qwen3-ASR 0.6B（高精度歌声）" },
];

const aiLanguages = [
  { value: "auto", title: "自动检测（中/英/日/韩/粤）" },
  { value: "zh", title: "中文" },
  { value: "en", title: "英语" },
  { value: "ja", title: "日语" },
  { value: "ko", title: "韩语" },
  { value: "yue", title: "粤语" },
];

function formatMiB(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
}

/** Mid-lightness accents that read on both light and dark menu bars. */
const menubarHighlights = [
  { name: "跟随系统", color: "system" },
  { name: "晴空", color: "#3D9BFF" },
  { name: "薄荷", color: "#2FBF8A" },
  { name: "落日", color: "#FF8A3D" },
  { name: "珊瑚", color: "#FF6B5E" },
  { name: "樱粉", color: "#FF6FA3" },
  { name: "鎏金", color: "#E6B422" },
  { name: "紫雾", color: "#9B7BFF" },
];

/** Settings are persisted by Rust; the editable custom-provider form is a local draft. */
export function LyricsSettings(props: { settings: ReturnType<typeof createSettings> }) {
  const { settings, providers, editing, id, name, url, response, path, headers, error, custom, edit, move, save, remove, enable } = lyricsSettings(props);
  const asrModels = signal<AsrModelsStatus | null>(null);
  const asrBusyModel = signal<AsrModelId | null>(null);
  const asrError = signal("");
  let stopAsr: (() => void) | undefined;
  cleanup(() => stopAsr?.());
  effect(() => {
    const core = props.settings.core();
    if (!core || stopAsr) return;
    asrModels.set(core.lyrics.asrModelStatus() as AsrModelsStatus);
    stopAsr = core.lyrics.onAsrModelChange(s => asrModels.set(s as AsrModelsStatus));
  });
  async function downloadModel(modelId: AsrModelId) {
    const core = props.settings.core();
    if (!core || asrBusyModel()) return;
    asrBusyModel.set(modelId); asrError.set("");
    try { await core.lyrics.downloadAsrModels(modelId); }
    catch (e) { asrError.set(String(e)); }
    finally { asrBusyModel.set(null); }
  }
  function cancelDownload() {
    props.settings.core()?.lyrics.cancelAsrModelDownload();
  }
  async function deleteModel(modelId: AsrModelId) {
    const core = props.settings.core();
    if (!core || asrBusyModel()) return;
    asrBusyModel.set(modelId); asrError.set("");
    try { await core.lyrics.deleteAsrModels(modelId); }
    catch (e) { asrError.set(String(e)); }
    finally { asrBusyModel.set(null); }
  }
  const statusOf = (modelId: AsrModelId): AsrModelStatus | null => asrModels()?.[modelId] ?? null;
  const activeModelReady = () => statusOf(settings().aiLyricsModel)?.status === "ready";
  const anyDownloading = () =>
    statusOf("sensevoice")?.status === "downloading" || statusOf("qwen3")?.status === "downloading";
  function modelDescription(modelId: AsrModelId) {
    const m = statusOf(modelId);
    if (!m) return "正在检查本地模型状态…";
    if (m.status === "notDownloaded") {
      return modelId === "sensevoice"
        ? `按需下载约 ${formatMiB(m.downloadBytes)}（中/英/日/韩/粤，约 30x 实时，原生逐字时间戳）。`
        : `按需下载约 ${formatMiB(m.downloadBytes)}（30+ 语种及方言，歌声断句与完整度更高）。`;
    }
    if (m.status === "downloading") {
      const pct = m.totalBytes > 0 ? Math.min(100, Math.round((m.downloadedBytes / m.totalBytes) * 100)) : 0;
      return `${m.stage} · ${pct}%（${formatMiB(m.downloadedBytes)} / ${formatMiB(m.totalBytes)}）`;
    }
    if (m.status === "ready") {
      if (modelId === "qwen3") {
        const hybrid = statusOf("sensevoice")?.status === "ready";
        return hybrid
          ? `已就绪 · 占用 ${formatMiB(m.sizeBytes)}（已启用 SenseVoice 声学锚点逐字对齐）`
          : `已就绪 · 占用 ${formatMiB(m.sizeBytes)}（能量包络逐字对齐；同时下载 SenseVoice 可获得声学级逐字精度）`;
      }
      return `已就绪 · 占用 ${formatMiB(m.sizeBytes)}（离线运行，空闲自动释放内存）`;
    }
    return `下载失败：${m.message}`;
  }
  return <View testID="lyrics-settings" class="flex-col gap-5">
    <If when={platform.os === "macos"}>
      <SettingSection title="媒体中心与菜单栏">
        <SettingSwitchRow label="在媒体中心显示当前歌词" checked={settings().notificationLyrics}
          onChange={notificationLyrics => void props.settings.update({ notificationLyrics })} />
        <SettingSwitchRow divider label="菜单栏歌词" checked={settings().menubarLyricsVisible}
          onChange={menubarLyricsVisible => void props.settings.update({ menubarLyricsVisible })} />
        <SettingCardBlock divider>
          <Text class="text-foreground" style={{ fontSize: token("sidebar-text-size") }}>菜单栏逐字高亮</Text>
          <ColorPresets label="菜单栏逐字高亮" presets={menubarHighlights} value={settings().menubarLyricHighlight}
            onSelect={menubarLyricHighlight => void props.settings.update({ menubarLyricHighlight })} />
        </SettingCardBlock>
        <SettingRow divider title="菜单栏高亮颜色"
          description={settings().menubarLyricHighlight === "system" ? "跟随系统强调色" : settings().menubarLyricHighlight.toUpperCase()}>
          <ColorPickerButton label="菜单栏高亮颜色" value={settings().menubarLyricHighlight} fallback="#007AFF"
            onChange={menubarLyricHighlight => void props.settings.update({ menubarLyricHighlight })} />
        </SettingRow>
      </SettingSection>
    </If>
    <If when={desktopAvailable}><DesktopLyricsSettings settings={props.settings} /></If>
    <SettingSection title="远端歌词" action={<Button label="添加 HTTP 来源" size="sm" variant="ghost" onPress={() => edit()} />}>
      <SettingSwitchRow label="自动查找远端歌词" description="本地文件与音乐来源优先；远端按以下顺序查找，逐字歌词优先。"
        checked={settings().lyricsAutoSearch}
        onChange={lyricsAutoSearch => void props.settings.update({ lyricsAutoSearch })} />
      <Each of={providers()} key={p => p.id}>{(p, index) =>
        <SettingRow divider title={p().name} description={custom(p().id) ? "自定义 HTTP" : "内置提供方"}>
          <If when={!!custom(p().id)}>
            <Button label="编辑" accessibilityLabel={`编辑 ${p().name}`} size="sm"
              onPress={() => edit(custom(p().id))} />
            <Button label="删除" accessibilityLabel={`删除 ${p().name}`} size="sm"
              onPress={() => void remove(p().id)} />
          </If>
          <Button label="上移" accessibilityLabel={`上移 ${p().name}`} size="sm"
            disabled={index() === 0} onPress={() => move(p().id, -1)} />
          <Button label="下移" accessibilityLabel={`下移 ${p().name}`} size="sm"
            disabled={index() === providers().length - 1} onPress={() => move(p().id, 1)} />
          <SettingSwitch label={`启用 ${p().name}`} hideLabel
            checked={!settings().lyricsProvidersDisabled.includes(p().id)} onChange={enabled => void enable(p().id, enabled)} />
        </SettingRow>
      }</Each>
    </SettingSection>
    <If when={editing()}>
      <SettingSection title={id() ? "编辑 HTTP 来源" : "新建 HTTP 来源"}>
        <SettingCardBlock>
          <Field label="来源名称" value={name()} onChange={v => name.set(v)} />
          <Field label="URL 模板" value={url()} onChange={v => url.set(v)} placeholder="https://example.com/lyrics?title={title}" />
          <Text class="text-xs text-muted-foreground">模板变量：{"{title}、{artist}、{album}、{duration}"}，请求时自动编码。</Text>
        </SettingCardBlock>
        <SettingSelectRow divider label="响应类型" value={response()} items={[
          { value: "text", title: "文本 / LRC" }, { value: "json", title: "JSON" },
        ]} onChange={v => response.set(v)} />
        <SettingCardBlock divider>
          <If when={response() === "json"}><Field label="JSON 路径" value={path()} onChange={v => path.set(v)} placeholder="data.lyrics.0" /></If>
          <Field label="Headers（JSON）" value={headers()} onChange={v => headers.set(v)} />
          <If when={!!error()}><Text class="text-sm text-destructive">{error()}</Text></If>
          <View class="flex-row gap-2">
            <Button label="保存来源" variant="primary" onPress={() => void save()} />
            <Button label="取消编辑" onPress={() => editing.set(false)} />
          </View>
        </SettingCardBlock>
      </SettingSection>
    </If>
    <SettingSection title="本地歌词生成">
      <SettingSwitchRow label="无歌词时自动生成逐字歌词"
        description={activeModelReady()
          ? "仅在本地、来源插件与远端均未找到同步歌词时触发，直接复用当前音频流离线识别。"
          : "请先在下方下载当前所选识别模型；首次下载完成后将自动开启。"}
        disabled={!activeModelReady()}
        checked={activeModelReady() && settings().aiLyricsEnabled}
        onChange={aiLyricsEnabled => void props.settings.update({ aiLyricsEnabled })} />
      <SettingSelectRow divider label="识别模型" value={settings().aiLyricsModel}
        items={aiModels}
        onChange={aiLyricsModel => void props.settings.update({ aiLyricsModel })} />
      <SettingRow divider title="SenseVoice Small（轻量模型）" description={modelDescription("sensevoice")}>
        <If when={statusOf("sensevoice")?.status === "notDownloaded"}>
          <Button label="下载模型" variant={settings().aiLyricsModel === "sensevoice" ? "primary" : "secondary"}
            size="sm" disabled={anyDownloading()} loading={asrBusyModel() === "sensevoice"}
            onPress={() => void downloadModel("sensevoice")} />
        </If>
        <If when={statusOf("sensevoice")?.status === "downloading"}>
          <Button label="取消" size="sm" onPress={cancelDownload} />
        </If>
        <If when={statusOf("sensevoice")?.status === "failed"}>
          <Button label="重试" variant="primary" size="sm" disabled={anyDownloading()}
            loading={asrBusyModel() === "sensevoice"} onPress={() => void downloadModel("sensevoice")} />
        </If>
        <If when={statusOf("sensevoice")?.status === "ready"}>
          <Button label="删除模型" variant="destructive" size="sm" disabled={anyDownloading()}
            loading={asrBusyModel() === "sensevoice"} onPress={() => void deleteModel("sensevoice")} />
        </If>
      </SettingRow>
      <SettingRow divider title="Qwen3-ASR 0.6B（高精度模型）" description={modelDescription("qwen3")}>
        <If when={statusOf("qwen3")?.status === "notDownloaded"}>
          <Button label="下载模型" variant={settings().aiLyricsModel === "qwen3" ? "primary" : "secondary"}
            size="sm" disabled={anyDownloading()} loading={asrBusyModel() === "qwen3"}
            onPress={() => void downloadModel("qwen3")} />
        </If>
        <If when={statusOf("qwen3")?.status === "downloading"}>
          <Button label="取消" size="sm" onPress={cancelDownload} />
        </If>
        <If when={statusOf("qwen3")?.status === "failed"}>
          <Button label="重试" variant="primary" size="sm" disabled={anyDownloading()}
            loading={asrBusyModel() === "qwen3"} onPress={() => void downloadModel("qwen3")} />
        </If>
        <If when={statusOf("qwen3")?.status === "ready"}>
          <Button label="删除模型" variant="destructive" size="sm" disabled={anyDownloading()}
            loading={asrBusyModel() === "qwen3"} onPress={() => void deleteModel("qwen3")} />
        </If>
      </SettingRow>
      <If when={!!asrError()}>
        <SettingCardBlock divider>
          <Text class="text-sm text-destructive">{asrError()}</Text>
        </SettingCardBlock>
      </If>
      <SettingSelectRow divider label="优先识别语言" value={settings().aiLyricsLanguage}
        items={aiLanguages}
        onChange={aiLyricsLanguage => void props.settings.update({ aiLyricsLanguage })} />
      <SettingSwitchRow divider label="分离伴奏人声"
        description="显著提升副歌与重编曲识别率；关闭可进一步降低耗时与内存占用。"
        checked={settings().aiLyricsSeparateVocals}
        onChange={aiLyricsSeparateVocals => void props.settings.update({ aiLyricsSeparateVocals })} />
    </SettingSection>
  </View>;
}
