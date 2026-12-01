import { Image, safeArea, Scroll, Text, token, View, type JSX } from "nsh";
import { Button as Pressable, Sheet as BaseSheet } from "nsh/base";
import { Icon } from "../../../ui/Icon";
import { focus } from "../../../ui/Button";
import { Button, type Option } from "./Controls";

/** The sheet owns the modal surface and handle. A queue can supply its own virtualized scroll area. */
export function Sheet(p: { open: boolean; title: string; note?: string; close: () => void; children: JSX.Element; list?: boolean; trailing?: JSX.Element; confirmation?: boolean }) {
  const title = () => <Text role="header" class="text-center font-semibold text-foreground" style={{ fontSize: p.confirmation ? 16 : 15 }}>{p.title}</Text>;
  return <BaseSheet side="bottom" open={p.open} onOpenChange={e => { if (!e.open) p.close(); }} closeOnSwipe detents={["medium", "large"]}
    grabber grabberClass="mt-2 mb-3 h-1 w-9 rounded-full self-center bg-border" grabberAccessibilityLabel="调整面板高度"
    popupClass="rounded-t-(--mobile-sheet-radius) bg-mobile-group-surface overflow-hidden" backdropClass="bg-mobile-kit-backdrop" accessibilityLabel={p.title}>
    <If when={p.list} else={<Scroll class="flex-1" keyboardDismissMode="on-drag" contentClass="px-5" contentStyle={{ paddingBottom: safeArea().bottom + 16 }}>
      {title()}<If when={!!p.note}><Text class="mt-2 text-muted-foreground" style={{ fontSize: 13, lineHeight: 19 }}>{p.note}</Text></If>
      <View class={p.confirmation ? "mt-5 gap-2" : "mt-3 gap-2"}>{p.children}<Button title="取消" variant="secondary" onPress={p.close} /></View>
    </Scroll>}><View class="flex-1 px-5" style={{ paddingBottom: safeArea().bottom + 16 }}>
      <View class="h-11 justify-center px-11">{title()}<View class="absolute right-0 inset-y-0 justify-center">{p.trailing}</View></View>
      {p.children}</View></If>
  </BaseSheet>;
}

/** A plain single-choice row for sheets and anchored source menus. */
export function Choice(p: { title: string; selected: boolean; onPress: () => void; logo?: string; source?: boolean }) {
  return <Pressable role={p.source ? "menuitemradio" : "option"} selected={p.selected} accessibilityLabel={p.title} onPress={p.onPress}
    class={`${p.source ? "h-11 px-3" : "h-12"} flex-row items-center gap-3 active:bg-muted active:opacity-60 ${focus}`}>
    <If when={!!p.logo}><Image src={p.logo!} class="size-(--mobile-source-menu-logo) rounded-full" style={{ objectFit: "cover" }} /></If>
    <If when={p.source && !p.logo}><Icon name="radio" class="size-(--mobile-source-menu-logo)" color="muted-foreground" /></If>
    <Text class={p.selected ? "flex-1 text-primary" : "flex-1 text-foreground"} style={{ fontSize: p.source ? token("mobile-source-menu-text") : 15, numberOfLines: 1, textOverflow: "ellipsis" }}>{p.title}</Text>
    <If when={p.selected}><Icon name="check" class="size-[18px]" color="primary" /></If></Pressable>;
}

/** Accessibility and selection both follow the stored option value. */
export function OptionSheet(p: { title: string; open: boolean; items: readonly Option[]; value: string; choose: (v: string) => void; close: () => void }) {
  return <Sheet open={p.open} title={p.title} close={p.close}><View role="listbox" accessibilityLabel={p.title}>
    <Each of={p.items} key={o => o.value}>{o => <Choice title={o().title} selected={o().value === p.value}
      onPress={() => { const id = o().value; p.close(); p.choose(id); }} />}</Each></View></Sheet>;
}

/** Visually distinguishes a destructive confirmation from a regular primary action. */
export function ConfirmSheet(p: { open: boolean; title: string; note: string; confirm: string; busy?: boolean; close: () => void; accept: () => void; danger?: boolean }) {
  return <Sheet open={p.open} title={p.title} note={p.note} close={p.close} confirmation>
    <Button title={p.confirm} variant={p.danger === false ? "primary" : "danger"} disabled={p.busy} onPress={p.accept} /></Sheet>;
}
