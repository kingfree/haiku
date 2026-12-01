import { Clipboard, List, platform, safeArea, Share, signal, Text, View, type AnimatedValue } from "nsh";
import { Button as Pressable } from "nsh/base";
import { entryKey, logViewer, PAGE } from "../../../state/diagnostics";
import { Button, ConfirmSheet, Group, Row, TextField, SelectRow, navBarHeight } from "../../ui/kit";
import type { PageProps } from "./context";

/** Diagnostics entry points available on a phone. */
export function Diagnostics(p: PageProps) {
  return <Group><Row first title="开发者模式" checked={!!p.settings.value()!.developerMode}
    toggle={developerMode => void p.settings.update({ developerMode })} /><Row title="日志查看器" onPress={() => p.open("logs", "日志查看器")} /></Group>;
}

/** The log list virtualizes matching entries; copy and share use Rust's redacted text. */
export function Logs(p: PageProps & { scroll: AnimatedValue }) {
  const l = logViewer(p), message = signal("");
  return <View class="flex-1 bg-background"><List class="flex-1" each={l.data().items} keyExtractor={entryKey} estimatedItemSize={70}
    scrollValue={p.scroll} contentStyle={{ paddingTop: navBarHeight() + 16, paddingHorizontal: 16, paddingBottom: safeArea().bottom + 16 }} keyboardDismissMode="on-drag"
    onLoadMore={() => { if (!l.loading() && l.limit() < l.data().total) l.limit.update(v => v + PAGE); }}
    header={<Group title="日志筛选"><TextField title="关键词" value={l.query()} change={q => l.refilter(() => l.query.set(q))} />
      <SelectRow title="频道" items={[{ value:"",title:"全部频道" },{ value:"app",title:"应用" },{ value:"plugin",title:"插件" }]} value={l.channel()} choose={v => l.refilter(() => l.channel.set(v))} />
      <SelectRow title="级别" items={[["","全部"],["debug","调试"],["info","信息"],["warn","警告"],["error","错误"]].map(([value,title]) => ({ value,title }))}
        value={l.level()} choose={v => l.refilter(() => l.level.set(v))} />
      <SelectRow title="来源" items={[{ value:"", title:"全部来源" }, ...p.plugins.value().sources.map(s => ({ value:s.sourceId,title:s.displayName || s.sourceId }))]}
        value={l.source()} choose={v => l.refilter(() => l.source.set(v))} />
      <View class="flex-row justify-between"><Button title="复制" onPress={() => void l.act(async () => { await Clipboard.writeText(await l.service.copyText(l.filter())); message.set("已复制筛选结果"); })} />
        <Button title="分享" onPress={() => void l.act(async () => { if (platform.os === "ios" || platform.os === "android") {
          const path = await l.service.shareLogs(l.filter()); await Share.show({ title: "Haiku 日志", files: [path] });
        } else { await l.service.exportLogs(); } })} />
        <Button title="清空…" variant="destructiveText" onPress={() => l.confirming.set(true)} /></View>
      <Text class="px-4 pb-2 text-xs text-muted-foreground">{l.error() || (l.result.error() ? String(l.result.error()) : message() || (l.loading() ? "正在加载…" : `共 ${l.data().total} 条`))}</Text></Group>}>
    {entry => <Pressable class="py-2 border-b border-border active:bg-muted active:opacity-60" onPress={() => l.expanded.update(prev => { const set = new Set(prev), key = entryKey(entry()); if (set.has(key)) set.delete(key); else set.add(key); return set; })}>
      <Text class="font-mono text-xs text-muted-foreground">{[entry().time,entry().level,entry().source].join(" · ")}</Text>
      <Text class="font-mono text-sm text-foreground" style={{ numberOfLines: l.expanded().has(entryKey(entry())) ? 0 : 2 }}>{entry().message}</Text>
      <If when={l.expanded().has(entryKey(entry())) && !!entry().detail}><Text class="font-mono text-xs text-muted-foreground">{entry().detail}</Text></If></Pressable>}</List>
    <ConfirmSheet open={l.confirming()} title="清空日志？" note="清空所选频道的全部日志，此操作无法撤销。" confirm="清空" close={() => l.confirming.set(false)}
      accept={() => void l.act(async () => { await l.service.clearLogs(l.channel()); l.limit.set(PAGE); l.confirming.set(false); })} /></View>;
}
