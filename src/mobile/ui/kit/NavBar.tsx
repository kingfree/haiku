import { computed, safeArea, Text, token, View, type AnimatedNode, type AnimatedValue, type JSX } from "nsh";
import { Button as Pressable } from "nsh/base";
import { focus } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { topBarMaterial } from "../glassSurface";

/** The scroll view drives both the material and its one-pixel separator on the native graph. */
export function ScrollBackplate(p: { scroll: AnimatedValue; height: number; fadeRange?: [number, number] }) {
  const opacity = computed(() => p.scroll.interpolate({ inputRange: p.fadeRange ?? [0, token("mobile-discover-bar-fade")], outputRange: [0, 1], extrapolate: "clamp" }));
  return <View class="absolute inset-x-0 top-0 pointer-events-none" style={{ height: p.height, ...topBarMaterial("discover"), opacity: opacity() }} />;
}

/** Total content clearance above the first row of a pushed page. */
export const navBarHeight = () => safeArea().top + token("mobile-kit-navbar-height");

// The 22pt chevron starts at x=8.25 in its 24-unit SVG, including the stroke.
const arrowLeadingInset = 22 * 8.25 / 24;

/** Shared back control for pushed mobile pages. */
export function BackButton(p: { onPress: () => void }) {
  return <Pressable class={`h-11 w-[22px] items-center justify-center active:opacity-60 ${focus}`} hitSlop={{ left: 11, right: 11 }} accessibilityLabel="返回" onPress={p.onPress}>
    <Icon name="left" class="size-[22px]" />
  </Pressable>;
}

/** A centered title stays clear of the navigation and trailing actions. */
export function NavBar(p: { scroll: AnimatedValue; title: string; titleOpacity?: AnimatedNode;
  back?: () => void; action?: string; actionDisabled?: boolean; onAction?: () => void; trailing?: JSX.Element }) {
  return <View class="absolute inset-x-0 top-0 justify-end" style={{ height: navBarHeight(), pointerEvents: "box-none" }}>
    <ScrollBackplate scroll={p.scroll} height={navBarHeight()} />
    <View class="h-(--mobile-kit-navbar-height) flex-row items-center justify-between pr-(--mobile-content-edge)" style={{ pointerEvents: "box-none",
      paddingLeft: token("mobile-content-edge") - arrowLeadingInset }}>
      <View class="absolute inset-y-0 inset-x-14 justify-center pointer-events-none" style={{ opacity: p.titleOpacity }}><Text role="header" class="text-center text-base font-semibold text-foreground"
        style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>{p.title}</Text></View>
      <If when={!!p.back}><BackButton onPress={p.back!} /></If>
      {p.trailing}
      <If when={!!p.action}><Pressable class={`h-11 min-w-11 items-end justify-center active:opacity-60 disabled:opacity-40 ${focus}`} disabled={p.actionDisabled} onPress={p.onAction}>
        <Text class="text-sm font-medium text-primary">{p.action}</Text></Pressable></If>
    </View></View>;
}
