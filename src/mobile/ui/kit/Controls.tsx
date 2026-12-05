import { computed, createAnimatedValue, effect, reduceMotion, signal, Text, token, View, type InputRef, type JSX } from "nsh";
import { Button as Pressable, Input, Slider as Range, Switch as Toggle } from "nsh/base";
import { Icon, type IconName } from "../../../ui/Icon";
import { focus } from "../../../ui/Button";

/** Values stay independent of their localized option labels. */
export type Option = { value: string; title: string };

function thumbShadow() {
  return [{ x: 0, y: 1, blur: 3, color: token("mobile-kit-shadow") }];
}

const tones = {
  primary: ["bg-primary", "text-primary-foreground"], secondary: ["bg-muted", "text-foreground"],
  text: ["", "text-primary"], danger: ["bg-destructive/12", "text-destructive"], destructiveText: ["", "text-destructive"],
} as const;

/** A 44-point action that uses the same press and disabled states in forms and sheets. */
export function Button(p: { title: string; onPress: () => void; variant?: keyof typeof tones; pill?: boolean | "compact"; disabled?: boolean;
  iconOnly?: IconName; selected?: boolean; colors?: { background: string; foreground: string; border?: string } }) {
  const tone = () => tones[p.variant ?? "text"];
  const compact = () => p.pill === "compact";
  const backdrop = () => compact()
    ? (p.iconOnly ? "inset-1 rounded-full" : "inset-x-0 inset-y-1 rounded-full")
    : (p.pill ? "inset-0 rounded-full" : "inset-x-0 inset-y-1.5 rounded-(--radius-panel)");
  return <Pressable accessibilityLabel={p.title} disabled={p.disabled} selected={p.selected} onPress={p.onPress}
    class={`min-w-(--mobile-touch-target) h-(--mobile-touch-target) ${p.iconOnly ? "w-(--mobile-touch-target) shrink-0" : compact() ? "px-5" : "px-3"} items-center justify-center active:opacity-60 disabled:opacity-40 ${focus}`}>
    <View class={`absolute ${backdrop()} ${tone()[0]}`}
      style={{ backgroundColor: p.colors?.background, borderColor: p.colors?.border, borderWidth: p.colors?.border ? 1 : 0 }} />
    <If when={!!p.iconOnly} else={<Text class={`text-sm font-medium ${tone()[1]}`} style={{ color: p.colors?.foreground }}>{p.title}</Text>}>
      <Icon name={p.iconOnly!} class={compact() ? "size-(--mobile-track-play-icon-size)" : undefined} tint={p.colors?.foreground} />
    </If></Pressable>;
}

/** The Rust switch owns focus, keyboard activation and checked semantics for the whole row. */
export function Switch(p: { title: string; checked: boolean; standalone?: boolean; disabled?: boolean; toggle: (on: boolean) => void; children?: JSX.Element }) {
  const fraction = createAnimatedValue(Number(p.checked));
  effect(() => {
    const target = Number(p.checked);
    if (reduceMotion()) fraction.set(target);
    else void fraction.timing(target, { duration: 180, easing: "easeOut" });
  });
  const trackColor = computed(() => fraction.interpolate({ inputRange: [0, 1], outputRange: [token("mobile-switch-off"), token("primary")] }));
  const travel = fraction.mul(token("mobile-switch-width") - token("mobile-switch-thumb-width") - 2 * token("mobile-switch-inset"));
  return <Toggle class={`${p.standalone ? "min-w-11 pr-3 justify-end" : "flex-1 px-3 py-3 active:bg-muted"} self-stretch flex-row items-center gap-3 active:opacity-60 disabled:opacity-40 ${focus}`}
    checked={p.checked} disabled={p.disabled} accessibilityLabel={p.title} onChange={e => p.toggle(e.checked)} trackClass="hidden" thumbClass="hidden">
    {p.children}
    <View class="w-(--mobile-switch-width) h-5 rounded-full p-(--mobile-switch-inset) shrink-0 justify-center pointer-events-none" style={{ backgroundColor: trackColor() }}>
      <View class="w-(--mobile-switch-thumb-width) h-full rounded-full bg-mobile-kit-thumb" style={{ boxShadow: thumbShadow(), transform: [{ translateX: travel }] }} />
    </View></Toggle>;
}

/** The native range behavior positions the thumb and fill during the drag, including on a vertical rail. */
export function Slider(p: { title: string; value: number; min: number; max: number; step: number;
  vertical?: boolean; disabled?: boolean; change: (v: number) => void }) {
  return <Range axis={p.vertical ? "vertical" : "horizontal"} accessibilityLabel={p.title} value={p.value}
    min={p.min} max={p.max} step={p.step} disabled={p.disabled} onChange={e => { if (typeof e.value === "number") p.change(e.value); }}
    class={p.vertical ? "w-full h-(--mobile-kit-eq-height) disabled:opacity-40" : "w-full h-11 disabled:opacity-40"}
    trackClass={p.vertical ? "h-full w-full py-2.5 items-center" : "h-11 px-2.5 justify-center"}
    indicatorClass={p.vertical ? "flex-1 w-1 rounded-full bg-muted" : "w-full h-1 rounded-full bg-muted"} rangeClass="rounded-full bg-primary"
    thumbClass={`size-[18px] rounded-full bg-mobile-kit-thumb border-border active:scale-[1.22222] group-active:scale-[1.22222] transition-transform duration-100 ease-out motion-reduce:transition-none ${focus}`}
    thumbStyle={{ borderWidth: 0.5, boxShadow: thumbShadow() }} />;
}

/** The selection travels in segment units, so rotating the device preserves its position. */
export function Segmented(p: { items: Option[]; value: string; choose: (value: string) => void }) {
  const index = () => p.items.findIndex(o => o.value === p.value);
  const selected = createAnimatedValue(index()), width = signal(0);
  const slot = () => width() / p.items.length;
  const offset = computed(() => selected.mul(slot()));
  effect(() => {
    if (reduceMotion()) selected.set(index());
    else void selected.timing(index(), { duration: 200, easing: "easeOut" });
  });
  return <View class="p-2"><View class="h-8 p-0.5 justify-center rounded-full bg-mobile-chip-surface">
    <View role="radiogroup" class="flex-1 flex-row items-center" onLayout={e => width.set(e.bounds.size.width)}>
      <View class="absolute inset-y-0 left-0 rounded-full bg-mobile-group-surface pointer-events-none"
        style={{ width: slot(), boxShadow: thumbShadow(), transform: [{ translateX: offset() }] }} />
      <Each of={p.items} key={o => o.value}>{o => <Pressable role="radio" selected={o().value === p.value} accessibilityLabel={o().title}
        hitSlop={{ top: 6, bottom: 6 }} class={`flex-1 h-full justify-center items-center rounded-full active:opacity-60 ${focus}`} onPress={() => p.choose(o().value)}>
        <Text class={o().value === p.value ? "font-medium text-foreground" : "text-muted-foreground"} style={{ fontSize: 13 }}>{o().title}</Text>
      </Pressable>}</Each></View></View></View>;
}

type FieldProps = { disabled?: boolean; title: string; value: string; change: (s: string) => void; secret?: boolean; multi?: boolean; placeholder?: string;
  inputRef?: (node: InputRef) => void; select?: (start: number, end: number) => void; error?: string; inset?: boolean; search?: boolean; submit?: (s: string) => void };

/** NSH provides text editing and the IME. The kit draws the field, label, focus ring and error. */
export function TextField(p: FieldProps) {
  const editor = () => <Input ref={node => p.inputRef?.(node)} accessibilityLabel={p.title}
    disabled={p.disabled} value={p.value} masked={p.secret} multiline={p.multi} placeholder={p.placeholder}
    autoCapitalize="none" autoCorrect={false} returnKeyType={p.search ? "search" : undefined}
    onSelectionChange={e => p.select?.(e.start, e.end)} onChange={e => p.change(e.value)} onSubmit={e => p.submit?.(e.text)}
    class={`${p.search ? "flex-1 min-w-0 h-full" : `${p.multi ? "min-h-24 py-2" : "h-11"} rounded-xl bg-muted px-3.5 border-[1.5px] border-transparent focus:border-primary/50`} text-sm text-foreground placeholder:text-muted-foreground`} />;
  if (p.search) return editor();
  return <View class={`py-2 gap-1.5 ${p.inset === false ? "" : "px-3"}`}><Text class="text-xs text-muted-foreground">{p.title}</Text>{editor()}
    <If when={!!p.error}><Text role="alert" class="text-xs text-destructive">{p.error}</Text></If></View>;
}
