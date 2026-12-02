import { computed, signal, Text, View, type AnimatedValue } from "nsh";
import { cacheSettings } from "../../../state/cacheSettings";
import { scrapeSettings } from "../../../state/scrapeSettings";
import { SectionTitle, Button, ConfirmDialog, Group, OrderButtons, Row, SelectRow, SettingsList } from "../../ui/kit";
import type { PageProps } from "./context";

const modes = [{ value: "replace", title: "覆盖现有字段" }, { value: "missing", title: "只填补缺失字段" }];
const limits = [0.5, 1, 2, 5, 10, 20].map(n => ({ value: String(n * 1024 ** 3), title: n === 0.5 ? "512 MiB" : n + " GiB" }));

/** Shows measured online cache usage alongside the configured budget. */
export function Storage(p: PageProps) {
  const c = cacheSettings(), v = () => p.settings.value()!;
  const amount = () => c.usage() ? (c.usage()!.usedBytes / 1024 ** 2).toLocaleString(undefined, { maximumFractionDigits: 1 }) + " MiB" : "正在读取…";
  const ratio = () => Math.round((c.usage()?.usedBytes ?? 0) * 100 / v().mediaCacheMaxBytes);
  return <><Group title="缓存用量" note={c.error() || (c.usage.error() ? String(c.usage.error()) : "")}>
    <View class="p-4 gap-2"><Text class="text-xs text-muted-foreground">在线音频缓存</Text>
      <Text class="text-3xl font-semibold text-foreground">{amount()}</Text>
      <View class="h-1.5 bg-muted rounded-full overflow-hidden"><View class="h-full bg-primary" style={{ width: `${Math.min(100, ratio())}%` }} /></View>
      <If when={!!c.usage()}><Text class="text-xs text-muted-foreground">已用容量上限的 {ratio()}%</Text></If></View>
    <Button title="清理媒体缓存" variant="destructiveText" disabled={!c.usage()?.usedBytes || c.busy()} onPress={() => c.confirming.set(true)} /></Group>
    <Group title="缓存设置"><Row first title="媒体缓存" checked={v().mediaCacheEnabled} toggle={mediaCacheEnabled => void p.settings.update({ mediaCacheEnabled })} />
      <SelectRow title="缓存容量上限" value={String(v().mediaCacheMaxBytes)} items={limits}
        choose={n => void p.settings.update({ mediaCacheMaxBytes: Number(n) })} /></Group>
    <Group><Row first title="元数据刮削" note={modes.find(m => m.value === (v().scrapeMode ?? "replace"))!.title} onPress={() => p.open("scrape", "元数据刮削")} /></Group>
    <ConfirmDialog open={c.confirming()} title="清理媒体缓存？" note={`将移除 ${amount()} 在线音频缓存，已下载的文件会保留。`} confirm="清理"
      busy={c.busy()} close={() => c.confirming.set(false)} accept={() => void c.clear()} /></>;
}

/** Dedicated metadata settings include scraper plugins even when music-source search is off. */
export function Scrape(p: PageProps & { scroll: AnimatedValue }) {
  const s = scrapeSettings(p), sources = computed(s.sources), sorting = signal(false);
  const orderAction = () => <If when={sources().length > 1}><Button title={sorting() ? "完成" : "调整顺序"} onPress={() => sorting.set(!sorting())} /></If>;
  return <SettingsList scroll={p.scroll} bottom={p.bottom} id={source => source.sourceId}
    groups={[{ title: "候选来源", items: sources(), empty: "暂无可用的刮削来源", action: orderAction, joined: true }]}
    header={<View><SectionTitle title="匹配与来源" /><View class="rounded-t-(--mobile-group-radius) overflow-hidden bg-mobile-group-surface"><SelectRow first title="刮削应用模式" value={s.value().scrapeMode ?? "replace"} items={modes}
      choose={scrapeMode => void p.settings.update({ scrapeMode })} /><Row title="使用音乐来源查找候选" checked={!!s.value().scrapeUseMusicPlugins}
      toggle={scrapeUseMusicPlugins => void p.settings.update({ scrapeUseMusicPlugins })} /></View></View>}
    footer={<View class="mx-2 mt-2"><Text class="text-xs text-muted-foreground">并发查找候选，匹配明确时自动采用。写回音频标签需另行确认。</Text>
      <If when={!!p.settings.error()}><Text class="text-destructive">{p.settings.error()}</Text></If></View>}>
    {(x, i, count) => <Row first={!i()} ordinal={String(i() + 1).padStart(2, "0")} title={x().displayName || x().sourceId} checked={!s.disabled().includes(x().sourceId)}
      toggle={sorting() && count() > 1 ? undefined : on => void s.enable(x().sourceId, on)}>
      <If when={sorting() && count() > 1}><OrderButtons title={x().displayName || x().sourceId} index={i()} count={count()} move={by => s.move(x().sourceId, by)} /></If>
    </Row>}</SettingsList>;
}
