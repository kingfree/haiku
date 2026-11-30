import {
  computed, createAnimatedValue, effect, platform, reduceMotion, safeArea, ShaderEffect,
  shadersAvailable, signal, Text, token, View, type PanEvent,
} from "nsh";
import { Icon, type IconName } from "../../ui/Icon";
import { liquidGlass } from "./liquidGlass";

const spring = { stiffness: 620, damping: 44 };
const androidApi = platform.os === "android" ? Number(platform.version) : undefined;
function supportsBackdropBlur() {
  if (androidApi !== undefined) return androidApi >= 31;
  if (platform.os !== "web") return platform.os === "ios";
  const { CSS } = globalThis as { CSS?: { supports(property: string, value: string): boolean } };
  return CSS?.supports("backdrop-filter", "blur(24px)") || CSS?.supports("-webkit-backdrop-filter", "blur(24px)");
}

/** Space inside scroll content for the floating bar and the system gesture area. */
export function tabBarClearance() {
  return token("mobile-tabbar-clearance") + safeArea().bottom;
}

/** A controlled mobile tab bar. The page changes once the lens settles on its destination. */
export function GlassTabBar(props: {
  items: readonly { title: string; icon: IconName }[];
  selectedIndex: number;
  onChange: (event: { index: number }) => void;
}) {
  const width = signal(0);
  const blur = supportsBackdropBlur();
  const slot = computed(() => width() / Math.max(1, props.items.length));
  const inset = () => token("mobile-tabbar-lens-inset");
  const lensHeight = () => token("mobile-tabbar-height") - 2 * inset();
  const optics = () => !reduceMotion() && shadersAvailable() && (androidApi === undefined || androidApi >= 29);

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
  let lifted = true;
  let landed: number | undefined;
  effect(() => {
    landed = undefined;
    base.set(props.selectedIndex);
  });

  function commit() {
    if (!lifted || landed === undefined) return;
    const index = landed;
    landed = undefined;
    if (index !== props.selectedIndex) props.onChange({ index });
  }
  function pressDown() {
    lifted = false;
    if (optics()) void press.spring(1, spring);
  }
  async function pressUp() {
    if (dragging) return;
    if (optics() && !(await press.spring(0, spring)).finished) return;
    lifted = true;
    commit();
  }
  async function snap(index: number, velocity = 0) {
    landed = undefined;
    const slide = reduceMotion() ? base.timing(index, { duration: 140, easing: "easeOut" })
      : base.spring(index, { ...spring, velocity });
    if ((await slide).finished) {
      landed = index;
      commit();
    }
  }
  function fingerIndex(event: PanEvent, translation: number) {
    return (event.origin.x - token("mobile-tabbar-inset") + translation) / slot() - 0.5;
  }
  function panStart(event: PanEvent) {
    dragging = true;
    landed = undefined;
    base.set(fingerIndex(event, 0));
    pressDown();
  }
  function panEnd(event: PanEvent) {
    const index = Math.max(0, Math.min(props.items.length - 1, fingerIndex(event, event.translation.x)));
    dragging = false;
    base.set(index);
    drag.set(0);
    void pressUp();
    void snap(event.cancelled ? props.selectedIndex : Math.round(index), event.cancelled ? 0 : event.velocity.x / slot());
  }

  return <View class="absolute bottom-(--mobile-tabbar-gap) left-(--mobile-tabbar-inset) right-(--mobile-tabbar-inset) h-(--mobile-tabbar-height)"
    style={{ marginBottom: "env(safe-area-inset-bottom)" }} onLayout={e => width.set(e.bounds.size.width)}>
    <View class="absolute inset-0 rounded-full border border-mobile-tabbar-highlight pointer-events-none"
      style={{ glassEffect: "regular", backdropFilter: "blur(24px)",
        backgroundColor: blur ? token("mobile-tabbar-surface") : token("background"),
        boxShadow: [{ x: 0, y: 3, blur: 12, color: token("mobile-tabbar-shadow") }] }} />
    <If when={width() > 0 && props.items.length > 0}>
      <ShaderEffect role="tablist" class="absolute inset-0 flex-row"
        source={optics() ? liquidGlass : undefined} paused={true}
        maxSampleOffset={Math.ceil(Math.max(slot(), lensHeight()) * 0.2)}
        uniforms={{ centerX: center(), width: slot() - 2 * inset(), height: lensHeight(), radius: lensHeight() / 2,
          press, stretch: stretch(), tint: token("primary"), highlight: token("mobile-tabbar-highlight") }}
        pan={{ x: drag }} panActivation={{ activeOffsetX: 6, failOffsetY: 10 }}
        onPanStart={panStart} onPanEnd={panEnd}>
        <If when={!optics()}>
          <View class="absolute rounded-full bg-primary/12 pointer-events-none"
            style={{ left: inset(), top: inset(), height: lensHeight(), width: slot() - 2 * inset(),
              transform: [{ translateX: position().mul(slot()) }] }} />
        </If>
        <Each of={props.items} key={item => item.title}>{(item, index) =>
          <View role="tab" accessibilityLabel={item().title} accessibilityState={{ selected: props.selectedIndex === index() }}
            class="flex-1 items-center justify-center gap-(--mobile-tabbar-label-gap)"
            style={{ opacity: props.selectedIndex === index() ? 1 : 0.7 }}
            onPressDown={pressDown} onPressUp={pressUp} onPress={() => snap(index())}>
            <Icon name={item().icon} class="size-(--mobile-tabbar-icon-size)"
              color={props.selectedIndex === index() ? "primary" : "foreground"} />
            <Text class={props.selectedIndex === index() ? "font-medium text-primary" : "font-medium text-foreground"}
              style={{ fontSize: token("mobile-tabbar-label-size") }}>{item().title}</Text>
          </View>
        }</Each>
      </ShaderEffect>
    </If>
  </View>;
}
