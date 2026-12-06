import { Image, List, safeArea, Scroll, signal, Text, token, View, windowSize, type JSX, type SheetDetent } from "nsh";
import { Button as Pressable, Sheet as BaseSheet } from "nsh/base";
import { ToastOutlet } from "../../../ui/Toaster";
import { Icon } from "../../../ui/Icon";
import { focus } from "../../../ui/Button";
import { GlassPopover } from "../GlassPopover";
import { Button } from "./Controls";

/** The sheet owns the modal surface and handle. A queue can supply its own virtualized scroll area. */
export function Sheet(p: {
  open: boolean; title: string; customHeading?: boolean; note?: string; close: () => void; children: JSX.Element;
  list?: boolean; bleed?: boolean; trailing?: JSX.Element; fixedDetent?: SheetDetent; detents?: SheetDetent[];
  hideCancel?: boolean; surfaceColor?: string;
}) {
  const title = () => <Text role="header" class="font-semibold text-foreground" style={{ fontSize: 15, numberOfLines: 1, textOverflow: "ellipsis" }}>{p.title}</Text>;
  // Anchored menus measure layout coordinates. A single detent lays the panel out at its visible height.
  const handle = "absolute top-2.5 left-1/2 -ml-[18px] z-10 h-1 w-9 rounded-full bg-border";
  return <BaseSheet side="bottom" open={p.open} onOpenChange={e => { if (!e.open) p.close(); }} closeOnSwipe
    detents={p.fixedDetent ? [p.fixedDetent] : p.detents ?? ["medium", "large"]}
    grabber={!p.fixedDetent} grabberClass={handle} grabberAccessibilityLabel="调整面板高度"
    popupClass="rounded-t-(--mobile-sheet-radius) bg-mobile-group-surface overflow-hidden"
    popupStyle={p.surfaceColor ? { backgroundColor: p.surfaceColor } : undefined}
    backdropClass="bg-mobile-kit-backdrop" accessibilityLabel={p.title}>
    <If when={!!p.fixedDetent}><View class={handle} /></If>
    <If when={p.list} else={<Scroll class="flex-1" keyboardDismissMode="on-drag"
      contentClass={p.customHeading ? "px-4 pt-6" : "px-5 pt-4"}
      contentStyle={{ paddingBottom: safeArea().bottom + 16 }}>
      <If when={!p.customHeading}>{title()}</If>
      <If when={!!p.note}><Text class="mt-2 text-muted-foreground" style={{ fontSize: 13, lineHeight: 19 }}>{p.note}</Text></If>
      <View class={p.customHeading ? "" : "mt-3 gap-2"}>
        {p.children}
        <If when={!p.hideCancel}><Button title="取消" variant="secondary" onPress={p.close} /></If>
      </View>
    </Scroll>}><View class={p.bleed ? "flex-1" : "flex-1 px-5"} style={{ paddingBottom: safeArea().bottom + 16 }}>
      <If when={!p.customHeading}>
        <View class={`shrink-0 flex-row items-center justify-between gap-3 ${p.bleed ? "mx-5 h-16" : "h-12"}`}>
          <View class="flex-1 min-w-0">{title()}</View>{p.trailing}
        </View>
      </If>
      {p.children}</View></If>
    <If when={p.open}><ToastOutlet mobile /></If>
  </BaseSheet>;
}

/** A single-choice or action row shared by bottom sheets and anchored glass popover menus. */
export function Choice(p: {
  title: string; selected?: boolean; onPress: () => void; logo?: string; source?: boolean; menu?: boolean;
  count?: number; destructive?: boolean; disabled?: boolean;
}) {
  const inMenu = () => !!(p.menu || p.source);
  const labelClass = () => p.destructive ? "flex-1 text-destructive" : p.selected ? "flex-1 font-semibold text-primary" : "flex-1 text-foreground";
  return <Pressable role={inMenu() ? (p.selected === undefined ? "menuitem" : "menuitemradio") : "option"} selected={p.selected}
    disabled={p.disabled} accessibilityLabel={p.title} onPress={p.onPress}
    class={`${inMenu() ? `h-(--mobile-touch-target) px-3 rounded-(--radius-panel) ${p.selected ? "bg-mobile-glass-menu-selected" : ""}` : "h-12 active:bg-muted"} flex-row items-center gap-2.5 active:opacity-60 disabled:opacity-40 ${focus}`}>
    <If when={!!p.logo}><Image src={p.logo!} class="size-(--mobile-source-menu-logo) rounded-full" style={{ objectFit: "cover" }} /></If>
    <If when={p.source && !p.logo}><View class="size-(--mobile-source-menu-logo) rounded-full bg-muted items-center justify-center"><Icon name="radio" class="size-3.5" color="muted-foreground" /></View></If>
    <Text class={labelClass()} style={{ fontSize: inMenu() ? token("mobile-source-menu-text") : 15, numberOfLines: 1, textOverflow: "ellipsis" }}>{p.title}</Text>
    <If when={p.count != null}><Text class={p.selected ? "text-xs text-primary opacity-85" : "text-xs text-muted-foreground"}>{String(p.count)}</Text></If>
    <If when={p.selected}><Icon name="check" class={inMenu() ? "size-4" : "size-[18px]"} color="primary" /></If></Pressable>;
}

/** One option or action entry inside a GlassMenu. */
export type GlassMenuItem = {
  value: string; title: string; destructive?: boolean;
};

/** Anchors settings choices and actions to their trigger and scrolls menus taller than half the window. */
export function GlassMenu(p: {
  open: boolean; onOpenChange: (open: boolean) => void; items: readonly GlassMenuItem[]; value?: string;
  onSelect: (value: string) => void; trigger: JSX.Element;
  offset?: number; width?: number; accessibilityLabel: string;
}) {
  const menuWidth = () => Math.min(
    p.width ?? token("mobile-filter-menu-width"),
    windowSize().width - 2 * token("mobile-page-inset") - 2 * token("mobile-label-gap"),
  );
  function row(item: () => GlassMenuItem) {
    return <Choice menu title={item().title} destructive={item().destructive}
      selected={p.value === undefined ? undefined : item().value === p.value}
      onPress={() => { const id = item().value; p.onOpenChange(false); p.onSelect(id); }} />;
  }
  return <GlassPopover open={p.open} onOpenChange={p.onOpenChange} offset={p.offset} trigger={p.trigger}>
    <If when={p.items.length * (token("mobile-touch-target") + 2) > windowSize().height / 2} else={<View role="menu" accessibilityLabel={p.accessibilityLabel} class="gap-0.5" style={{ width: menuWidth() }}>
      <Each of={p.items} key={i => i.value}>{row}</Each>
    </View>}>
      <List role="menu" accessibilityLabel={p.accessibilityLabel} each={p.items} keyExtractor={i => i.value}
        estimatedItemSize={token("mobile-touch-target")}
        style={{ width: menuWidth(), height: Math.min(p.items.length * token("mobile-touch-target"), windowSize().height / 2) }}>
        {row}
      </List>
    </If>
  </GlassPopover>;
}

/** A labeled trigger for settings commands that have no current selection. */
export function ActionMenu(p: {
  title: string; items: readonly GlassMenuItem[]; onSelect: (value: string) => void; disabled?: boolean; trailing?: boolean;
}) {
  const open = signal(false);
  return <GlassMenu open={open() && !p.disabled} onOpenChange={next => open.set(next && !p.disabled)}
    items={p.items} onSelect={p.onSelect} accessibilityLabel={p.title}
    trigger={<View role="button" focusable={!p.disabled} accessibilityLabel={p.title}
      accessibilityState={{ disabled: !!p.disabled, expanded: open() && !p.disabled }}
      class={`h-11 min-w-11 justify-center active:opacity-60 ${p.trailing ? "items-end" : "items-center px-3"} ${p.disabled ? "opacity-40" : ""} ${focus}`}>
      <Text class="text-sm font-medium text-primary">{p.title}</Text>
    </View>} />;
}
