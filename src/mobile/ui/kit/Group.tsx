import { createAnimatedValue, Image, pixelRatio, Scroll, signal, Text, token, View, type AnimatedValue, type JSX } from "nsh";
import { Button as Pressable } from "nsh/base";
import { focus } from "../../../ui/Button";
import { Icon, type IconName } from "../../../ui/Icon";
import { Slider, Switch, type Option } from "./Controls";
import { OptionSheet } from "./Sheet";

/** The common scrolling column clears both the pinned bar and the current bottom transport. */
export function GroupScroll(p: { bottom: number; top: number; scroll: AnimatedValue; children: JSX.Element }) {
  return <Scroll class="flex-1 bg-background" scrollValue={p.scroll} keyboardDismissMode="on-drag"
    contentClass="px-(--mobile-group-inset) gap-(--mobile-group-gap)" contentStyle={{ paddingTop: p.top, paddingBottom: p.bottom }}>{p.children}</Scroll>;
}

/** The title and note align with text inside the card. */
export function Group(p: { title?: string; action?: JSX.Element; note?: string; children: JSX.Element }) {
  return <View><If when={!!p.title}><View class="mx-3 mb-2 flex-row items-center justify-between"><Text role="header" class="text-xs text-muted-foreground">{p.title}</Text>{p.action}</View></If>
    <View class="bg-mobile-group-surface rounded-(--mobile-group-radius) overflow-hidden">{p.children}</View>
    <If when={!!p.note}><Text class="mx-3 mt-2 text-xs text-muted-foreground" style={{ lineHeight: 17 }}>{p.note}</Text></If></View>;
}

function Divider(p: { inset?: number }) {
  return <View class="bg-border" style={{ marginLeft: p.inset ?? 12, height: 1 / pixelRatio() }} />;
}

const singleLine = { numberOfLines: 1, textOverflow: "ellipsis" } as const;
type RowProps = { title: string; note?: string; value?: string; icon?: IconName; fallbackIcon?: IconName; logo?: string; plugin?: boolean;
  onPress?: () => void; checked?: boolean; toggle?: (on: boolean) => void;
  first?: boolean; disabled?: boolean; children?: JSX.Element };

/** Navigation and switches stay separate touch targets on rows offering both. */
export function Row(p: RowProps) {
  const hasLogo = () => !!p.logo || !!p.fallbackIcon;
  const titleInset = () => 12 + (hasLogo() ? 32 + 12 : p.icon ? 20 + 14 : 0);
  const content = () => <>
    <If when={!hasLogo() && !!p.icon}><Icon name={p.icon!} class="size-5 shrink-0 mr-0.5 opacity-70" /></If>
    <If when={hasLogo()}><View class={`${p.plugin ? "rounded-lg" : "rounded-full"} size-8 shrink-0 items-center justify-center overflow-hidden bg-muted`}>
      <If when={!!p.logo} else={<Icon name={p.fallbackIcon!} small color="muted-foreground" />}>
        <Image src={p.logo!} class="size-full" style={{ objectFit: "cover" }} /></If></View></If>
    <View class="flex-1 min-w-0 gap-0.5">
      <Text class={`text-sm text-foreground ${p.plugin ? "font-medium" : ""}`} style={p.plugin ? { ...singleLine, lineHeight: 17 } : undefined}>{p.title}</Text>
      <If when={!!p.note}><Text class="text-xs text-muted-foreground" style={{ ...singleLine, numberOfLines: p.plugin ? 1 : 3, lineHeight: 17 }}>{p.note}</Text></If></View>
    <If when={!!p.value || (!!p.onPress && !p.toggle)}><View class="min-w-0 shrink flex-row items-center gap-1"
      style={{ marginRight: p.onPress && !p.toggle ? -14 * 8.25 / 24 : 0 }}>
      <If when={!!p.value}><Text class="min-w-0 shrink text-muted-foreground" style={{ ...singleLine, fontSize: 13 }}>{p.value}</Text></If>
      <If when={!!p.onPress && !p.toggle}><Icon name="right" class="size-3.5 opacity-60" color="muted-foreground" /></If></View></If></>;
  return <><If when={!p.first}><Divider inset={titleInset()} /></If><View class={`${p.plugin ? "min-h-[60px]" : "min-h-(--mobile-row-height)"} flex-row items-center`}>
    <If when={!!p.onPress}><Pressable class={`self-stretch flex-1 flex-row items-center gap-3 px-3 py-3 active:bg-muted active:opacity-60 disabled:opacity-40 ${focus}`}
      disabled={p.disabled} accessibilityLabel={[p.title, p.note, p.value].filter(Boolean).join("，")} onPress={p.onPress}>{content()}</Pressable></If>
    <If when={!!p.toggle}><Switch standalone={!!p.onPress} title={p.title} checked={!!p.checked} disabled={p.disabled} toggle={on => p.toggle!(on)}>
      <If when={!p.onPress}>{content()}</If></Switch></If>
    <If when={!p.onPress && !p.toggle}><View class="flex-1 flex-row items-center gap-3 px-3 py-3">{content()}</View></If>
    {p.children}
  </View></>;
}

/** A row that opens the kit's single-choice sheet. */
export function SelectRow(p: { title: string; items: Option[]; value?: string; choose: (v: string) => void; first?: boolean; disabled?: boolean }) {
  const open = signal(false);
  return <><Row first={p.first} title={p.title} disabled={p.disabled} onPress={() => open.set(true)}
    value={p.items.find(o => o.value === p.value)?.title ?? p.value} />
    <OptionSheet open={open()} title={p.title} items={p.items} value={p.value ?? ""} choose={p.choose} close={() => open.set(false)} /></>;
}

/** A full-width slider with a stable numeric caption. */
export function SliderRow(p: { title: string; value: number; display: string; min: number; max: number; step: number; disabled?: boolean; change: (v: number) => void }) {
  return <><Divider /><View class="min-h-(--mobile-row-slider-height) px-3 justify-center">
    <View class="flex-row items-center"><Text class="flex-1 text-sm text-foreground">{p.title}</Text>
      <Text class="text-muted-foreground" style={{ fontVariant: ["tabular-nums"], fontSize: 13 }}>{p.display}</Text></View>
    <Slider {...p} /></View></>;
}

/** The handle claims vertical drags independently of the switch on its row. */
export function OrderHandle(p: { title: string; move: (offset: number) => void }) {
  const drag = createAnimatedValue(0);
  return <View class="w-11 h-11 mr-1 items-center justify-center" accessibilityLabel={`调整${p.title}顺序`} pan={{ y: drag }}
    accessibilityActions={[{ name: "up", label: "上移" }, { name: "down", label: "下移" }]} onAccessibilityAction={e => p.move(e.actionName === "up" ? -1 : 1)}
    panActivation={{ activeOffsetY: 6, failOffsetX: 12 }} onPanEnd={e => { if (!e.cancelled) p.move(Math.round(e.translation.y / token("mobile-row-height"))); drag.set(0); }}>
    <Text class="text-xl text-muted-foreground">≡</Text></View>;
}
