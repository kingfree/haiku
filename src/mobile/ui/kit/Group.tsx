import { Image, pixelRatio, Scroll, signal, Text, token, View, type AnimatedValue, type JSX, type ScrollEvent, type ScrollRef } from "nsh";
import { Button as Pressable } from "nsh/base";
import { focus } from "../../../ui/Button";
import { Icon, type IconName } from "../../../ui/Icon";
import { Slider, Switch, type Option } from "./Controls";
import { GlassMenu } from "./Sheet";
import { navBarHeight } from "./NavBar";

/** Native lists take padding from one content style for their header, rows and footer. */
export function settingsContentPadding(bottom: number, top = navBarHeight() + token("mobile-settings-top")) {
  return { paddingHorizontal: token("mobile-group-inset"), paddingTop: top, paddingBottom: bottom };
}

/** The common scrolling column clears both the pinned bar and the current bottom transport. */
export function GroupScroll(p: {
  bottom: number; top: number; scroll: AnimatedValue; onScroll?: (e: ScrollEvent) => void;
  scrollEventThrottle?: number; scrollRef?: (node: ScrollRef) => void; children: JSX.Element;
}) {
  return <Scroll ref={p.scrollRef} class="flex-1 bg-background" scrollValue={p.scroll} onScroll={p.onScroll}
    scrollEventThrottle={p.scrollEventThrottle} keyboardDismissMode="on-drag"
    contentStyle={{ ...settingsContentPadding(p.bottom, p.top), gap: token("mobile-group-gap") }}>{p.children}</Scroll>;
}

/** The title and note align with text inside the card. */
export function Group(p: { bare?: boolean; title?: string; action?: JSX.Element; note?: string; children: JSX.Element }) {
  return <View><If when={!!p.title}><SectionTitle title={p.title!} action={p.action} /></If>
    <View class={p.bare ? "" : "bg-mobile-group-surface rounded-(--mobile-group-radius) overflow-hidden"}>{p.children}</View>
    <If when={!!p.note}><Text class="mx-3 mt-2 text-xs text-muted-foreground" style={{ lineHeight: 17 }}>{p.note}</Text></If></View>;
}

function Divider(p: { inset?: number }) {
  return <View class="bg-border" style={{ marginLeft: p.inset ?? token("mobile-card-gap"), height: 1 / pixelRatio() }} />;
}

const singleLine = { numberOfLines: 1, textOverflow: "ellipsis" } as const;
type RowProps = { title: string; note?: string; value?: string; icon?: IconName; fallbackIcon?: IconName; logo?: string; plugin?: boolean;
  expanded?: boolean; ordinal?: string; onPress?: () => void; checked?: boolean; toggle?: (on: boolean) => void;
  first?: boolean; disabled?: boolean; children?: JSX.Element };

/** Navigation and switches stay separate touch targets on rows offering both. */
export function Row(p: RowProps) {
  const hasLogo = () => !!p.logo || !!p.fallbackIcon;
  const titleInset = () => token("mobile-card-gap") + (hasLogo()
    ? token(p.plugin ? "mobile-plugin-logo" : "mobile-row-avatar") + token("mobile-card-gap")
    : p.icon ? token("mobile-row-icon") + token("mobile-row-icon-gap") : 0);
  const content = () => <>
    <If when={!!p.ordinal}><Text class="min-w-5 text-xs font-mono text-muted-foreground">{p.ordinal}</Text></If>
    <If when={!hasLogo() && !!p.icon}><Icon name={p.icon!} class="size-(--mobile-row-icon) shrink-0 mr-0.5 opacity-70" /></If>
    <If when={hasLogo()}><View class={`${p.plugin ? "rounded-lg" : "rounded-full"} ${p.plugin ? "size-(--mobile-plugin-logo)" : "size-(--mobile-row-avatar)"} shrink-0 items-center justify-center overflow-hidden bg-muted ${p.plugin && !p.checked ? "opacity-45" : ""}`}>
      <If when={!!p.logo} else={<Icon name={p.fallbackIcon!} small color="muted-foreground" />}>
        <Image src={p.logo!} class="size-full" style={{ objectFit: "cover" }} /></If></View></If>
    <View class="flex-1 min-w-0 gap-0.5">
      <Text class={`text-sm text-foreground ${p.plugin ? "font-medium" : ""}`} style={p.plugin ? { ...singleLine, lineHeight: 17 } : undefined}>{p.title}</Text>
      <If when={!!p.note}><Text class="text-xs text-muted-foreground" style={{ ...singleLine, numberOfLines: p.plugin ? 1 : 3, lineHeight: 17 }}>{p.note}</Text></If></View>
    <If when={!!p.value || (!!p.onPress && !p.toggle)}><View class="min-w-0 shrink flex-row items-center gap-1"
      style={{ marginRight: p.onPress && !p.toggle ? -token("mobile-row-chevron") * 8.25 / 24 : 0 }}>
      <If when={!!p.value}><Text class="min-w-0 shrink text-muted-foreground" style={{ ...singleLine, fontSize: 13 }}>{p.value}</Text></If>
      <If when={!!p.onPress && !p.toggle}><Icon name={p.expanded ? "down" : "right"} class="size-(--mobile-row-chevron) opacity-60" color="muted-foreground" /></If></View></If></>;
  return <><If when={!p.first}><Divider inset={titleInset()} /></If><View class={`${p.plugin ? "min-h-(--mobile-plugin-height)" : "min-h-(--mobile-row-height)"} flex-row items-center`}>
    <If when={!!p.onPress}><Pressable class={`self-stretch flex-1 flex-row items-center gap-3 px-3 py-3 active:bg-muted active:opacity-60 disabled:opacity-40 ${focus}`}
      accessibilityHint={p.expanded === undefined ? undefined : p.expanded ? "收起" : "展开"} disabled={p.disabled} accessibilityLabel={[p.title, p.note, p.value].filter(Boolean).join("，")} onPress={p.onPress}>{content()}</Pressable></If>
    <If when={!!p.toggle}><Switch standalone={!!p.onPress} title={p.title} checked={!!p.checked} disabled={p.disabled} toggle={on => p.toggle!(on)}>
      <If when={!p.onPress}>{content()}</If></Switch></If>
    <If when={!p.onPress && !p.toggle}><View class="flex-1 flex-row items-center gap-3 px-3 py-3">{content()}</View></If>
    {p.children}
  </View></>;
}

/** A row that opens an anchored Liquid Glass single-choice menu. */
export function SelectRow(p: { title: string; items: Option[]; value?: string; choose: (v: string) => void; first?: boolean; disabled?: boolean }) {
  const open = signal(false);
  const label = () => p.items.find(o => o.value === p.value)?.title ?? p.value ?? "";
  return <><If when={!p.first}><Divider /></If>
    <GlassMenu open={open() && !p.disabled} onOpenChange={next => open.set(next && !p.disabled)}
      items={p.items} value={p.value} onSelect={p.choose} offset={2}
      width={token("mobile-source-menu-width")} accessibilityLabel={p.title}
      trigger={<View role="button" focusable={!p.disabled} accessibilityState={{ disabled: !!p.disabled, expanded: open() && !p.disabled }}
        accessibilityLabel={[p.title, label()].filter(Boolean).join("，")}
        class={`min-h-(--mobile-row-height) flex-row items-center gap-3 px-3 py-3 active:bg-muted active:opacity-60 ${p.disabled ? "opacity-40" : ""} ${focus}`}>
        <Text class="flex-1 text-sm text-foreground">{p.title}</Text>
        <View class="min-w-0 shrink flex-row items-center gap-1">
          <If when={!!label()}><Text class="min-w-0 shrink text-muted-foreground" style={{ ...singleLine, fontSize: 13 }}>{label()}</Text></If>
          <View style={{ rotate: open() ? "180deg" : "0deg" }}>
            <Icon name="down" class="size-(--mobile-row-chevron) opacity-60" color="muted-foreground" />
          </View>
        </View>
      </View>} /></>;
}

/** A full-width slider with a stable numeric caption. */
export function SliderRow(p: { title: string; value: number; display: string; min: number; max: number; step: number; disabled?: boolean; change: (v: number) => void }) {
  return <><Divider /><View class="min-h-(--mobile-row-slider-height) px-3 justify-center">
    <View class="flex-row items-center"><Text class="flex-1 text-sm text-foreground">{p.title}</Text>
      <Text class="text-muted-foreground" style={{ fontVariant: ["tabular-nums"], fontSize: 13 }}>{p.display}</Text></View>
    <Slider {...p} /></View></>;
}


/** Aligns group headings and optional trailing actions across cards and lists. */
export function SectionTitle(p: { title: string; action?: JSX.Element }) {
  return <View class="mx-2 mb-2 flex-row items-center justify-between">
    <Text role="header" class="text-(--mobile-body-size) font-medium text-muted-foreground">{p.title}</Text>{p.action}
  </View>;
}

/** A two-column destination with either an inline value or a longer task description. */
export function Tile(p: { title: string; icon: IconName; value: string; task?: boolean; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityLabel={p.title + "，" + p.value} disabled={p.disabled} onPress={p.onPress}
    class={`flex-1 min-w-0 min-h-(--mobile-settings-tile-height) justify-between gap-3 px-4 py-3 rounded-(--mobile-group-radius) bg-mobile-group-surface active:opacity-60 disabled:opacity-40 ${focus}`}>
    <Icon name={p.icon} /><View class={p.task ? "gap-1" : "flex-row flex-wrap items-end justify-between gap-1"}>
      <Text class="text-sm font-medium text-foreground">{p.title}</Text>
      <Text class="text-xs text-muted-foreground">{p.value}</Text>
    </View></Pressable>;
}

/** Ordering buttons only offer moves within the currently visible group. */
export function OrderButtons(p: { title: string; index: number; count: number; move: (delta: number) => void }) {
  return <View class="flex-row"><Each of={[-1, 1]}>{delta => <Pressable
    accessibilityLabel={(delta() < 0 ? "上移" : "下移") + p.title} disabled={p.index + delta() < 0 || p.index + delta() >= p.count}
    class={`size-11 items-center justify-center active:opacity-60 disabled:opacity-30 ${focus}`} onPress={() => p.move(delta())}>
    <Text class="text-base text-primary">{delta() < 0 ? "↑" : "↓"}</Text></Pressable>}</Each></View>;
}
