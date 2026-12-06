import {
  computed, createAnimatedValue, effect, reduceMotion, safeArea, signal, Text, token, View,
  type AnimatedNode, type PanEvent, type ViewRef,
} from "nsh";
import { Button } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { focus } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { glassSurface } from "./glassSurface";

export const LIQUID_DOCK_HEIGHT = 54;
export const LIQUID_DOCK_BOTTOM_GAP = 10;
export const LIQUID_DOCK_MINI_GAP = 8;

/** Vertical lift MiniPlayer uses to rest cleanly above the floating Liquid Glass dock. */
export const LIQUID_DOCK_LIFT = LIQUID_DOCK_HEIGHT + LIQUID_DOCK_MINI_GAP;

const BAR_PAD = 4;

export interface LiquidTabItem {
  id: string;
  label: string;
  icon: IconName;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * Floating iOS 26-inspired Liquid Glass bottom dock: a 3-tab glass capsule whose highlight pill
 * tracks finger drags synchronously on the native UI thread, paired with a detached search orb.
 */
export function LiquidTabBar(p: {
  items: readonly LiquidTabItem[];
  selected: number;
  select: (index: number) => void;
  onDoubleTapActive?: () => void;
  onSearch: () => void;
  /** 0 = fully visible, 1 = smoothly tucked away below the bottom edge. */
  collapse: AnimatedNode;
  collapsed: boolean;
}) {
  const width = signal(0);
  const baseX = createAnimatedValue(0);
  const dragX = createAnimatedValue(0);
  const dragLift = createAnimatedValue(0);

  let barRef: ViewRef | null = null;
  let barPageX = 0;
  let dragging = false;
  let dragStartBaseX = 0;
  let syncedSelected = Math.max(0, p.selected);
  let lastActiveTapIndex = -1;
  let lastActiveTapAt = 0;
  let liftGen = 0;

  const count = () => Math.max(1, p.items.length);
  const maxIndex = () => Math.max(1, count() - 1);
  const tabWidth = () => width() / count();
  const safeTabWidth = () => Math.max(1, tabWidth());
  const maxTravel = () => safeTabWidth() * maxIndex();

  // Drive pill translation, rubber-band overdrag, and tab tint interpolation entirely on the UI thread.
  const rawX = baseX.add(dragX);
  const indicatorX = computed(() => {
    const tw = safeTabWidth();
    const maxX = maxTravel();
    const over = tw * 0.8;
    const band = tw * 0.14;
    return rawX.interpolate({
      inputRange: [-over, 0, maxX, maxX + over],
      outputRange: [-band, 0, maxX, maxX + band],
      extrapolate: "clamp",
    });
  });

  const liftScaleX = computed(() => dragLift.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.07],
    extrapolate: "clamp",
  }));
  const liftScaleY = computed(() => dragLift.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.14],
    extrapolate: "clamp",
  }));

  const dockTranslateY = computed(() => p.collapse.mul(LIQUID_DOCK_HEIGHT + safeArea().bottom + 24));
  const dockOpacity = computed(() => p.collapse.interpolate({
    inputRange: [0, 0.75, 1],
    outputRange: [1, 0.25, 0],
    extrapolate: "clamp",
  }));

  function settleLift() {
    liftGen += 1;
    if (reduceMotion()) {
      dragLift.set(0);
      return;
    }
    void dragLift.spring(0, { stiffness: 360, damping: 28, mass: 1 });
  }

  function animateTo(index: number, pulseGlass: boolean) {
    const targetX = clamp(index, 0, count() - 1) * tabWidth();
    dragX.set(0);
    if (reduceMotion()) {
      baseX.set(targetX);
      dragLift.set(0);
      return;
    }
    if (pulseGlass) {
      const gen = ++liftGen;
      void dragLift.timing(0.55, { duration: 90, easing: "easeOut" }).then(() => {
        if (liftGen === gen && !dragging) settleLift();
      });
    }
    void baseX.spring(targetX, { stiffness: 420, damping: 32, mass: 1 });
  }

  effect(() => {
    const tw = tabWidth();
    if (tw <= 0 || p.selected < 0 || dragging) return;
    if (p.selected !== syncedSelected) {
      syncedSelected = p.selected;
      animateTo(p.selected, false);
    }
  });

  function onPanStart(e: PanEvent) {
    const tw = tabWidth();
    if (tw <= 0) return;
    dragging = true;
    lastActiveTapAt = 0;
    liftGen += 1;

    const currentX = clamp(p.selected, 0, count() - 1) * tw;
    const localStartX = e.origin.x - barPageX - BAR_PAD;
    const activeCenter = currentX + tw * 0.5;
    // Keep exact grab point when dragging from the active pill; pull the pill under the finger otherwise.
    dragStartBaseX = Math.abs(localStartX - activeCenter) <= tw * 0.55
      ? currentX
      : clamp(localStartX - tw * 0.5, 0, maxTravel());
    baseX.set(dragStartBaseX);

    Haptics.impact("light");
    if (reduceMotion()) dragLift.set(1);
    else void dragLift.spring(1, { stiffness: 380, damping: 25, mass: 1 });
  }

  function onPanEnd(e: PanEvent) {
    const tw = tabWidth();
    if (!dragging || tw <= 0) return;
    dragging = false;

    const maxX = maxTravel();
    const finalX = dragStartBaseX + e.translation.x;
    baseX.set(clamp(finalX, -tw * 0.8, maxX + tw * 0.8));
    dragX.set(0);

    const flingBias = e.cancelled ? 0 : clamp(e.velocity.x * 0.085, -tw * 0.65, tw * 0.65);
    const target = e.cancelled
      ? clamp(p.selected, 0, count() - 1)
      : clamp(Math.round((finalX + flingBias) / tw), 0, count() - 1);

    syncedSelected = target;
    const targetX = target * tw;
    if (reduceMotion()) baseX.set(targetX);
    else void baseX.spring(targetX, { stiffness: 420, damping: 32, mass: 1 });
    settleLift();

    if (target !== p.selected) {
      Haptics.selection();
      p.select(target);
    }
  }

  function pressTab(index: number) {
    if (dragging) return;
    if (index !== p.selected) {
      lastActiveTapAt = 0;
      syncedSelected = index;
      Haptics.selection();
      animateTo(index, true);
      p.select(index);
      return;
    }
    const now = Date.now();
    if (lastActiveTapIndex === index && now - lastActiveTapAt <= 380) {
      lastActiveTapAt = 0;
      Haptics.impact("light");
      p.onDoubleTapActive?.();
    } else {
      lastActiveTapIndex = index;
      lastActiveTapAt = now;
    }
  }

  function measureBar(boundsWidth: number) {
    const inner = Math.max(0, boundsWidth - BAR_PAD * 2);
    width.set(inner);
    if (!dragging && inner > 0) {
      baseX.set(clamp(p.selected, 0, count() - 1) * (inner / count()));
    }
    void barRef?.measure().then(m => {
      if (m) barPageX = m.pagePosition.x;
    });
  }

  return <View class="absolute inset-x-(--mobile-page-inset) flex-row items-center gap-2.5"
    accessibilityElementsHidden={p.collapsed}
    style={{
      bottom: LIQUID_DOCK_BOTTOM_GAP,
      marginBottom: "env(safe-area-inset-bottom)",
      opacity: dockOpacity(),
      transform: [{ translateY: dockTranslateY() }],
      pointerEvents: p.collapsed ? "none" : "box-none",
    }}>
    <View ref={node => { barRef = node; }} role="tablist" class="flex-1 rounded-full"
      style={{ height: LIQUID_DOCK_HEIGHT }}
      onLayout={e => measureBar(e.bounds.size.width)}
      pan={{ x: dragX }}
      panActivation={{ activeOffsetX: 3, failOffsetY: 28 }}
      onPanStart={onPanStart}
      onPanEnd={onPanEnd}>
      {/* Keep the backdrop-blurred glass capsule a static sibling so dragging the pill never invalidates its blur pass. */}
      <View class="absolute inset-0 rounded-full pointer-events-none" style={glassSurface("floating")} />
      <View class="flex-1 flex-row items-center p-1">
        <View class="absolute left-1 inset-y-1 rounded-full pointer-events-none"
          style={{
            width: tabWidth(),
            transform: [
              { translateX: indicatorX() },
              { scaleX: liftScaleX() },
              { scaleY: liftScaleY() },
            ],
            ...glassSurface("tab"),
          }}>
          <View class="absolute inset-0 rounded-full pointer-events-none"
            style={{
              opacity: dragLift,
              backgroundColor: token("mobile-glass-surface"),
              borderWidth: 1,
              borderColor: token("mobile-glass-highlight"),
            }} />
        </View>
        <Each of={p.items}>{(item, i) => {
          const idx = i();
          const active = () => p.selected === idx;
          const weight = computed(() => {
            const tw = safeTabWidth();
            const center = idx * tw;
            const span = tw * 0.55;
            return indicatorX().interpolate({
              inputRange: [center - span, center, center + span],
              outputRange: [idx === 0 ? 1 : 0, 1, idx === maxIndex() ? 1 : 0],
              extrapolate: "clamp",
            });
          });
          const mutedWeight = computed(() => weight().interpolate({
            inputRange: [0, 1],
            outputRange: [1, 0],
            extrapolate: "clamp",
          }));
          return <Button role="tab" selected={active()} accessibilityLabel={item().label}
            onPress={() => pressTab(idx)}
            class={`flex-1 h-full rounded-full items-center justify-center gap-0.5 ${focus}`}>
            <View class="size-[20px] items-center justify-center">
              <View class="absolute inset-0 items-center justify-center" style={{ opacity: mutedWeight() }}>
                <Icon name={item().icon} class="size-[20px]" color="muted-foreground" />
              </View>
              <View class="absolute inset-0 items-center justify-center" style={{ opacity: weight() }}>
                <Icon name={item().icon} class="size-[20px]" color="primary" />
              </View>
            </View>
            <View class="items-center justify-center">
              <Text class="font-medium text-muted-foreground"
                style={{ fontSize: 10, lineHeight: 12, numberOfLines: 1, opacity: mutedWeight() }}>{item().label}</Text>
              <Text class="absolute font-semibold text-primary"
                style={{ fontSize: 10, lineHeight: 12, numberOfLines: 1, opacity: weight() }}>{item().label}</Text>
            </View>
          </Button>;
        }}</Each>
      </View>
    </View>
    <Button accessibilityLabel="搜索歌曲、歌手、歌单" onPress={p.onSearch}
      class={`shrink-0 rounded-full items-center justify-center active:opacity-65 ${focus}`}
      style={{ width: LIQUID_DOCK_HEIGHT, height: LIQUID_DOCK_HEIGHT, ...glassSurface("floating") }}>
      <Icon name="search" class="size-[21px]" color="foreground" />
    </Button>
  </View>;
}
