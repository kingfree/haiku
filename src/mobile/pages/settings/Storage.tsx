import { Text, View } from "nsh";
import { cacheSettings } from "../../../state/cacheSettings";
import { scrapeSettings } from "../../../state/scrapeSettings";
import { Button, ConfirmSheet, OrderHandle, Group, Row, SelectRow } from "../../ui/kit";
import type { PageProps } from "./context";

/** Cache accounting and scraper order come from the same stores as desktop. */
export function Storage(p: PageProps) {
  const c = cacheSettings(), s = scrapeSettings(p), v = s.value;
  return <><Group title="缓存用量" note={c.error() || (c.usage.error() ? String(c.usage.error()) : "")}>
    <View class="p-4 gap-2"><Text class="text-2xl font-semibold text-foreground">{c.usage() ? `${(c.usage()!.usedBytes / 1024 ** 2).toFixed(1)} MiB` : "正在读取…"}</Text>
      <View class="h-1.5 bg-muted rounded-full overflow-hidden"><View class="h-full bg-primary" style={{ width: `${Math.min(100, (c.usage()?.usedBytes ?? 0) * 100 / v().mediaCacheMaxBytes)}%` }} /></View></View>
    <Row title="媒体缓存" checked={v().mediaCacheEnabled} toggle={mediaCacheEnabled => void p.settings.update({ mediaCacheEnabled })} />
    <SelectRow title="缓存容量上限" value={String(v().mediaCacheMaxBytes)} items={[0.5,1,2,5,10,20].map(n => ({ value: String(n * 1024 ** 3), title: n === 0.5 ? "512 MiB" : `${n} GiB` }))}
      choose={n => void p.settings.update({ mediaCacheMaxBytes: Number(n) })} /><Button title="清理媒体缓存" variant="destructiveText" onPress={() => c.confirming.set(true)} /></Group>
    <Group title="元数据刮削" note="并发查找候选，明确匹配自动采用，其余留待审阅。音频标签需另行确认写回。">
      <SelectRow first title="刮削应用模式" value={v().scrapeMode ?? "replace"} items={[{ value:"missing",title:"只填补缺失字段" },{ value:"replace",title:"覆盖现有字段" }]}
        choose={scrapeMode => void p.settings.update({ scrapeMode })} /><Row title="使用音乐来源查找候选" checked={!!v().scrapeUseMusicPlugins}
          toggle={scrapeUseMusicPlugins => void p.settings.update({ scrapeUseMusicPlugins })} />
      <Each of={s.sources()} key={x => x.sourceId}>{x => <Row title={x().displayName || x().sourceId} checked={!s.disabled().includes(x().sourceId)}
        toggle={on => void s.enable(x().sourceId, on)}>
        <OrderHandle title={x().displayName || x().sourceId} move={by => s.move(x().sourceId, by)} /></Row>}</Each></Group>
    <ConfirmSheet open={c.confirming()} title="清理媒体缓存？" note="仅移除在线音频的媒体缓存，已下载的文件会保留。" confirm="清理" busy={c.busy()} close={() => c.confirming.set(false)} accept={() => void c.clear()} /></>;
}
