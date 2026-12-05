import { computed, List, Text, token, View, type AnimatedValue, type JSX } from "nsh";
import { SectionTitle, settingsContentPadding } from "./Group";

interface Section<T> {
  title: string;
  items: readonly T[];
  action?: () => JSX.Element;
  empty?: string;
  joined?: boolean;
}
type Entry<T> = { key: string; group: Section<T>; index: number; item?: T };

/** One scroll owner virtualizes all sections, including their empty states and trailing actions. */
export function SettingsList<T>(p: {
  groups: Section<T>[]; id: (item: T) => string; scroll: AnimatedValue; bottom: number;
  header?: JSX.Element; footer?: JSX.Element;
  children: (item: () => T, index: () => number, count: () => number) => JSX.Element;
}) {
  const hasHeader = "header" in p;
  const entries = computed(() => p.groups.flatMap(group => {
    const rows: Entry<T>[] = group.items.map((item, index) => ({ key: p.id(item), group, index, item }));
    if (!rows.length && group.empty) rows.push({ key: group.title, group, index: 0 });
    return rows;
  }));
  return <List class="flex-1" scrollValue={p.scroll} contentStyle={settingsContentPadding(p.bottom)}
    keyboardDismissMode="on-drag" each={entries()} keyExtractor={e => e.key} estimatedItemSize={token("mobile-row-height")}
    header={p.header} footer={p.footer}>{(entry, position) => {
    const first = () => entry().index === 0, count = () => entry().group.items.length;
    const last = () => entry().index + 1 >= count();
    return <View><If when={first()}><View class={entry().group.joined ? "bg-mobile-group-surface border-t border-border" : position() > 0 || hasHeader ? "mt-(--mobile-group-gap)" : ""}>
      <SectionTitle title={entry().group.title} action={entry().group.action?.()} /></View></If>
      <View class={`bg-mobile-group-surface overflow-hidden ${first() && !entry().group.joined ? "rounded-t-(--mobile-group-radius)" : ""} ${last() ? "rounded-b-(--mobile-group-radius)" : ""}`}>
        <If when={entry().item !== undefined} else={<Text class="p-4 text-xs text-muted-foreground">{entry().group.empty}</Text>}>
          {p.children(() => entry().item!, () => entry().index, count)}
        </If></View></View>;
  }}</List>;
}
