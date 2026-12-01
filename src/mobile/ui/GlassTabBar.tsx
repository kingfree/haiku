import {
  computed, createAnimatedValue, effect, platform, reduceMotion, safeArea, ShaderEffect,
  shadersAvailable, signal, Text, token, View, type PanEvent,
} from "nsh";
import { Icon, type IconName } from "../../ui/Icon";
import { inactiveOpacity, liquidGlass } from "./liquidGlass";
import { glassSurface } from "./glassSurface";

const spring = { stiffness: 620, damping: 44 };
const androidApi = platform.os === "android" ? Number(platform.version) : undefined;

/** Space inside scroll content for the floating bar and the system gesture area. */
export function tabBarClearance(miniVisible: boolean) {
  const mini = miniVisible ? token("mobile-mini-height") + token("mobile-mini-gap") : 0;
  return token("mobile-tabbar-clearance") + mini + safeArea().bottom;
}

/** A controlled mobile tab bar whose lens follows the tap or drag destination. */
export function GlassTabBar(props: {
  items: readonly { title: string; icon: IconName }[];
  selectedIndex: number;
  onChange: (event: { index: number }) => void;
}) {
  const width = signal(0);
  const slot = computed(() => width() / Math.max(1, props.items.length));
  const inset = () => token("mobile-tabbar-lens-inset");
  const lensHeight = () => token("mobile-tabbar-height") - 2 * inset();
  const optics = () => !reduceMotion() && shadersAvailable() && (androidApi === undefined || androidApi >= 29);
  const fallbackSelected = (index: number) => !optics() && props.selectedIndex === index;

  // The resting position is in tabs so a rotation preserves the destination of an in-flight spring.
  const base = createAnimatedValue(props.selectedIndex);
  const drag = createAnimatedValue(0);
  const press = createAnimatedValue(0);
  const position = computed(() => {
    const last = props.items.length - 1;
    return base.add(drag.div(slot())).interpolate({ inputRange: [0, Math.max(1, last)], outputRange: [0, last] });
  });
  const center = computed(() => position().add(0.5).mul(slot()));
  const stretch = computed(() => position().mod(1).interpolate({
    inputRange: [0, 0.5, 1], outputRange: [0, 1, 0],
  }));

  let dragging = false;
  let target = props.selectedIndex;
  effect(() => {
    const index = props.selectedIndex;
    if (target === index) return;
    target = index;
    base.set(index);
  });

  function pressDown() {
    if (optics()) void press.spring(1, spring);
  }
  function pressUp() {
    if (!dragging && optics()) void press.spring(0, spring);
  }
  function snap(index: number, velocity = 0) {
    target = index;
    if (reduceMotion()) void base.timing(index, { duration: 140, easing: "easeOut" });
    else void base.spring(index, { ...spring, velocity });
    if (index !== props.selectedIndex) props.onChange({ index });
  }
  function fingerIndex(event: PanEvent, translation: number) {
    return (event.origin.x - token("mobile-tabbar-inset") + translation) / slot() - 0.5;
  }
  function panStart(event: PanEvent) {
    dragging = true;
    base.set(fingerIndex(event, 0));
    pressDown();
  }
  function panEnd(event: PanEvent) {
    const index = Math.max(0, Math.min(props.items.length - 1, fingerIndex(event, event.translation.x)));
    dragging = false;
    base.set(index);
    drag.set(0);
    pressUp();
    snap(event.cancelled ? props.selectedIndex : Math.round(index), event.cancelled ? 0 : event.velocity.x / slot());
  }

  return <View class="absolute bottom-(--mobile-tabbar-gap) left-(--mobile-tabbar-inset) right-(--mobile-tabbar-inset) h-(--mobile-tabbar-height)"
    style={{ marginBottom: "env(safe-area-inset-bottom)" }} onLayout={e => width.set(e.bounds.size.width)}>
    <View class="absolute inset-0 rounded-full pointer-events-none" style={glassSurface()} />
    <If when={width() > 0 && props.items.length > 0}>
      <ShaderEffect role="tablist" class="absolute inset-0 flex-row"
        source={optics() ? liquidGlass : undefined} paused={true}
        maxSampleOffset={Math.ceil(Math.max(slot(), lensHeight()) * 0.2)}
        uniforms={{ centerX: center(), width: slot() - 2 * inset(), height: lensHeight(), radius: lensHeight() / 2,
          press, stretch: stretch(), tint: token("primary"), pill: token("mobile-tabbar-pill"), highlight: token("mobile-tabbar-highlight") }}
        pan={{ x: drag }} panActivation={{ activeOffsetX: 6, failOffsetY: 10 }}
        onPanStart={panStart} onPanEnd={panEnd}>
        <If when={!optics()}>
          <View class="absolute rounded-full bg-mobile-tabbar-pill pointer-events-none"
            style={{ left: inset(), top: inset(), height: lensHeight(), width: slot() - 2 * inset(),
              transform: [{ translateX: position().mul(slot()) }] }} />
        </If>
        <Each of={props.items} key={item => item.title}>{(item, index) =>
          <View role="tab" accessibilityLabel={item().title} accessibilityState={{ selected: props.selectedIndex === index() }}
            class="flex-1 items-center justify-center gap-(--mobile-tabbar-label-gap)"
            style={{ opacity: fallbackSelected(index()) ? 1 : inactiveOpacity }}
            onPressDown={pressDown} onPressUp={pressUp} onPress={() => snap(index())}>
            <Icon name={item().icon} class="size-(--mobile-tabbar-icon-size)"
              color={fallbackSelected(index()) ? "primary" : "foreground"} />
            <Text class={fallbackSelected(index()) ? "font-medium text-primary" : "font-medium text-foreground"}
              style={{ fontSize: token("mobile-tabbar-label-size") }}>{item().title}</Text>
          </View>
        }</Each>
      </ShaderEffect>
    </If>
  </View>;
}
