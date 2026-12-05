import { Clipboard, computed, List, signal, Text, token, View, type AnimatedValue } from "nsh";
import { Share } from "nsh-extra";
import { Button as Pressable } from "nsh/base";
import { entryKey, logViewer, PAGE } from "../../../state/diagnostics";
import { GlassTabs } from "../../ui/GlassTabs";
import { Icon } from "../../../ui/Icon";
import { localDateTime } from "../../../ui/dateTime";
import { ActionMenu, Button, ConfirmDialog, Group, Row, Sheet, TextField, SelectRow, settingsContentPadding } from "../../ui/kit";
import type { PageProps } from "./context";

const levels = [{ value: "", title: "全部" }, { value: "error", title: "错误" }, { value: "warn", title: "警告" },
  { value: "info", title: "信息" }, { value: "debug", title: "调试" }];
const quick = levels.slice(0, 3);
const quickTitles = quick.map(item => item.title);
const channels = [{ value: "", title: "全部频道" }, { value: "app", title: "应用" }, { value: "plugin", title: "插件" }];

const logActions = [
  { value: "copy", title: "复制筛选结果" }, { value: "share", title: "分享筛选结果" },
  { value: "clear", title: "清空日志…", destructive: true },
];

/** The developer switch, filters and redacted log feed share one scrolling page. */
export function Diagnostics(p: PageProps & { scroll: AnimatedValue }) {
  const l = logViewer(p), message = signal(""), filtersOpen = signal(false);
  const sources = computed(() => [{ value: "", title: "全部来源" }, ...p.plugins.value().sources.map(s => ({ value: s.sourceId, title: s.displayName || s.sourceId }))]);
  const filterLabel = computed(() => [
    l.channel() && channels.find(c => c.value === l.channel())!.title,
    l.level() && levels.find(v => v.value === l.level())!.title,
    l.source() && (sources().find(s => s.value === l.source())?.title || l.source()),
  ].filter(Boolean).join(" / "));
  function selectAction(action: string) {
    switch (action) {
      case "copy":
        void l.act(async () => {
          await Clipboard.writeText(await l.service.copyText(l.filter()));
          message.set("已复制筛选结果");
        });
        break;
      case "share":
        void l.act(async () => Share.show({ title: "Haiku 日志", files: [await l.service.shareLogs(l.filter())] }));
        break;
      case "clear":
        l.confirming.set(true);
        break;
    }
  }
  function toggle(key: string) {
    l.expanded.update(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  return <View class="flex-1"><List class="flex-1" each={l.data().items} keyExtractor={entryKey}
    estimatedItemSize={token("mobile-plugin-height")} scrollValue={p.scroll} keyboardDismissMode="on-drag"
    contentStyle={settingsContentPadding(p.bottom)}
    onLoadMore={() => { if (!l.loading() && l.limit() < l.data().total) l.limit.update(v => v + PAGE); }}
    header={<View><Group title="开发选项"><Row first title="开发者模式" checked={!!p.settings.value()!.developerMode}
      toggle={developerMode => void p.settings.update({ developerMode })} /></Group>
      <View class="mt-(--mobile-group-gap) h-11 flex-row items-center px-3 gap-2 rounded-xl bg-mobile-group-surface">
        <Icon name="search" small color="muted-foreground" /><TextField search title="搜索日志关键词" placeholder="搜索日志" value={l.query()} change={q => l.refilter(() => l.query.set(q))} />
      </View><View class="flex-row items-center">
        <GlassTabs compact titles={quickTitles} selected={quick.findIndex(item => item.value === l.level())}
          select={i => l.refilter(() => l.level.set(quick[i].value))} />
        <Text class="ml-1 flex-1 min-w-0 text-xs text-muted-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>
          {l.loading() ? "正在加载…" : "共 " + l.data().total + " 条"}</Text>
        <Pressable class="h-11 min-w-11 items-center justify-center active:opacity-60" accessibilityLabel="筛选" accessibilityHint={filterLabel()}
          onPress={() => filtersOpen.set(true)}><Text class={filterLabel() ? "text-sm font-semibold text-primary" : "text-sm text-primary"}>筛选</Text></Pressable>
        <ActionMenu title="操作" trailing items={logActions} onSelect={selectAction} />
      </View>
      <If when={!!l.error() || !!l.result.error() || !!p.settings.error()}><Text class="text-destructive">{l.error() || p.settings.error() || String(l.result.error())}</Text></If>
      <If when={!!message()}><Text class="text-xs text-muted-foreground">{message()}</Text></If></View>}
    empty={<If when={!l.loading() && !l.result.error()}><Group><Row first title="没有匹配的日志" /></Group></If>}>
    {(entry, i) => <Pressable class={`gap-1 px-3.5 py-3 bg-mobile-group-surface active:opacity-60 ${i() ? "border-t border-border" : "rounded-t-(--mobile-group-radius)"} ${i() + 1 === l.data().items.length ? "rounded-b-(--mobile-group-radius)" : ""}`}
      accessibilityHint={l.expanded().has(entryKey(entry())) ? "收起详情" : "展开详情"} onPress={() => toggle(entryKey(entry()))}>
      <Text class={`font-mono text-xs ${entry().level === "error" ? "text-destructive" : "text-muted-foreground"}`}>
        {[localDateTime(entry().time), levels.find(l => l.value === entry().level)?.title || entry().level, entry().source].join(" · ")}</Text>
      <Text class="text-sm text-foreground" style={{ numberOfLines: l.expanded().has(entryKey(entry())) ? 0 : 2 }}>{entry().message}</Text>
      <If when={l.expanded().has(entryKey(entry()))}><Text class="text-xs text-muted-foreground">{[entry().channel === "app" ? "应用频道" : "插件频道", entry().detail].filter(Boolean).join(" · ")}</Text></If>
    </Pressable>}</List>
    <Sheet fixedDetent="medium" open={filtersOpen()} title="筛选日志" close={() => filtersOpen.set(false)}>
      <SelectRow first title="频道" items={channels} value={l.channel()} choose={v => l.refilter(() => l.channel.set(v))} />
      <SelectRow title="级别" items={levels} value={l.level()} choose={v => l.refilter(() => l.level.set(v))} />
      <SelectRow title="来源" items={sources()} value={l.source()} choose={v => l.refilter(() => l.source.set(v))} />
      <Button title="完成" onPress={() => filtersOpen.set(false)} /></Sheet>
    <ConfirmDialog open={l.confirming()} title="清空日志？" note={`将清空${l.channel() ? channels.find(c => c.value === l.channel())!.title + "频道" : "所有频道"}的全部日志，包含当前筛选隐藏的记录。此操作无法撤销。`}
      confirm="确认清空" close={() => l.confirming.set(false)} accept={() => void l.act(async () => { await l.service.clearLogs(l.channel()); l.limit.set(PAGE); l.confirming.set(false); })} /></View>;
}
