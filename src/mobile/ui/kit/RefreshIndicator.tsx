import { cleanup, createAnimatedValue, effect, reduceMotion, signal, untracked, View, type AnimatedValue } from "nsh";

/** The list keeps exactly this much room below the pinned bar during a refresh. */
export const refreshIndicator = { height: 56 };

/** Only a pull for the current data starts the indicator. Initial loads and page changes stay independent. */
export function createPullRefresh(key: () => string | undefined, loading: () => boolean, reload: () => void) {
  const pull = createAnimatedValue(0), requested = signal<string>();
  effect(() => {
    const current = key();
    if (!loading() || current !== untracked(requested)) requested.set(undefined);
  });
  function start() {
    requested.set(key());
    reload();
  }
  const refreshing = () => !!requested() && requested() === key();
  return {
    pull, refreshing,
    // UIKit removes the reserved inset if the refresh listener disappears mid-request.
    onRefresh: () => key() && (!loading() || refreshing()) ? start : undefined,
  };
}

// Mirrored around the middle bar, which leads both the pull and the beat, so the mark stays balanced.
const bars = [
  { height: 10, period: 700, step: 2 }, { height: 18, period: 820, step: 1 }, { height: 24, period: 560, step: 0 },
  { height: 18, period: 820, step: 1 }, { height: 10, period: 700, step: 2 },
];

/** A clipped overlay follows the list's native overscroll and tucks under the header as content scrolls up. */
export function RefreshIndicator(p: { pull: AnimatedValue; scroll?: AnimatedValue; top: number; refreshing: boolean }) {
  const height = refreshIndicator.height;
  const progress = p.pull.interpolate({ inputRange: [0, height], outputRange: [0, 1], extrapolate: "clamp" });
  const offset = progress.sub(1).mul(height / 2);
  const bump = progress.interpolate({ inputRange: [0, 0.84, 0.94, 1], outputRange: [1, 1, 1.08, 1] });
  const scrollLift = p.scroll?.interpolate({ inputRange: [0, height], outputRange: [0, -height], extrapolate: "clamp" });
  const scrollFade = p.scroll?.interpolate({ inputRange: [0, height * 0.55], outputRange: [1, 0], extrapolate: "clamp" });
  const lines = bars.map(bar => ({
    ...bar, beat: createAnimatedValue(1),
    grow: progress.interpolate({ inputRange: [bar.step * 0.12, 0.76 + bar.step * 0.12], outputRange: [0.2, 1], extrapolate: "clamp" }),
  }));
  const opacity = createAnimatedValue(1), playing = signal(false);
  effect(() => {
    const reduced = reduceMotion();
    if (p.refreshing) {
      playing.set(true);
      opacity.set(1);
      if (reduced) void opacity.keyframes([1, 0.4, 1], { duration: 1200, easing: "easeInOut", iterations: "infinite" });
      for (const line of lines) {
        line.beat.set(1);
        if (!reduced) void line.beat.keyframes([1, 0.35, 1], {
          duration: line.period, delay: line.step * 80, easing: "easeInOut", iterations: "infinite",
        });
      }
    } else if (untracked(playing)) {
      const exit = { duration: 200, easing: "easeOut" } as const;
      for (const line of lines) void line.beat.timing(reduced ? 1 : 0.2, exit);
      void opacity.timing(0, exit).then(({ finished }) => { if (finished && !p.refreshing) playing.set(false); });
    }
  });
  cleanup(() => {
    void opacity.stop();
    for (const line of lines) void line.beat.stop();
  });

  return <View class="absolute inset-x-0 overflow-hidden pointer-events-none" style={{ top: p.top, height }}
    accessible={p.refreshing} accessibilityElementsHidden={!p.refreshing} role={p.refreshing ? "progressbar" : undefined}
    accessibilityLabel={p.refreshing ? "正在刷新" : undefined}>
    <View class="h-full" style={scrollLift && scrollFade ? {
      opacity: scrollFade,
      transform: reduceMotion() ? undefined : [{ translateY: scrollLift }],
    } : undefined}>
      <View class="h-full flex-row items-center justify-center gap-[3px]" style={{
        opacity: playing() ? opacity : progress,
        transform: reduceMotion() ? undefined : [{ translateY: offset }, { scale: playing() ? 1 : bump }],
      }}>
        <Each of={lines}>{line => <View class="w-[3px] rounded-full bg-primary" style={{
          height: line().height, transform: [{ scaleY: reduceMotion() ? 1 : playing() ? line().beat : line().grow }],
        }} />}</Each>
      </View>
    </View>
  </View>;
}
