import { computed, createAnimatedValue, effect, reduceMotion, signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { glassSurface } from "./glassSurface";

/** The selected tab shares one glass capsule as it moves between equal-width targets. */
export function GlassTabs(p: { titles: readonly string[]; compact?: boolean; selected: number; select: (index: number) => void }) {
  const width = signal(0), position = createAnimatedValue(Math.max(0, p.selected));
  const tabWidth = () => width() / p.titles.length;
  const offset = computed(() => position.mul(tabWidth()));
  effect(() => {
    if (p.selected < 0) return;
    if (reduceMotion()) position.set(p.selected);
    else void position.timing(p.selected, { duration: 200, easing: "easeOut" });
  });
  return <View role="tablist" class={`h-(--mobile-touch-target) flex-row ${p.compact ? "shrink-0" : "mx-(--mobile-page-inset)"}`}
    style={{ pointerEvents: "box-none", width: p.compact ? p.titles.length * token("mobile-touch-target") : undefined }}
    onLayout={e => width.set(e.bounds.size.width)}>
    <View class={`absolute left-0 top-0 justify-center pointer-events-none ${p.compact ? "h-full px-0.5" : "h-(--mobile-home-tabs) px-2"}`}
      style={{ opacity: p.selected < 0 ? 0 : 1, width: tabWidth(), transform: [{ translateX: offset() }] }}>
      <View class="h-7 rounded-full" style={glassSurface("tab")} />
    </View>
    <Each of={p.titles}>{(title, i) => <Button role="tab" selected={p.selected === i()} accessibilityLabel={title()} onPress={() => p.select(i())}
      class={`flex-1 min-w-(--mobile-touch-target) items-center justify-center active:opacity-60 ${p.compact ? "h-full" : "h-(--mobile-home-tabs)"}`}
      hitSlop={{ bottom: p.compact ? 0 : token("mobile-touch-target") - token("mobile-home-tabs") }}>
      <Text class={`${p.compact ? "text-sm" : ""} ${p.selected === i() ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{title()}</Text>
    </Button>}</Each>
  </View>;
}
