import {
  colorScheme, computed, createAnimatedValue, effect, PanResponder, reduceMotion, safeArea,
  ShaderEffect, shadersAvailable, signal, Text, View, type AnimatedNode, type ViewRef,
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
const LENS_OVERFLOW = 12;
const DRAG_THRESHOLD = 4;

// Optical Liquid Glass lens shader: while the active pill lifts during a drag (or tap glide),
// it inflates slightly past the capsule edge, refracts both the live backdrop and tab icons/labels
// along a curved meniscus with subtle RGB prism dispersion, and catches directional Fresnel highlights.
const LIQUID_GLASS_LENS_SHADER = /* wgsl */ `
struct Uniforms {
  lens_x: f32,
  lens_w: f32,
  dark: f32,
  stretch: f32,
}

fn sd_pill(q: vec2f, b: vec2f, r: f32) -> f32 {
  let d = abs(q) - (b - vec2f(r));
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0) - r;
}

fn over(top: vec4f, bot: vec4f) -> vec4f {
  let a = top.a + bot.a * (1.0 - top.a);
  if (a <= 1e-5) {
    return vec4f(0.0);
  }
  let rgb = (top.rgb * top.a + bot.rgb * bot.a * (1.0 - top.a)) / a;
  return vec4f(rgb, a);
}

fn shade(uv: vec2f) -> vec4f {
  let size = max(nsh.size, vec2f(1.0));
  let p = uv * size;
  let lift = clamp(nsh.progress, 0.0, 1.0);
  if (lift <= 0.001) {
    return sample_content(uv);
  }

  let swell = clamp(nsh.progress, 0.0, 1.18);
  let is_dark = uniforms.dark > 0.5;
  let c = vec2f(uniforms.lens_x, size.y * 0.5);
  let hw = max(uniforms.lens_w * 0.5, 12.0) + (5.5 + uniforms.stretch * 6.0) * swell;
  let hh = max(size.y * 0.5 - 4.0, 10.0) + 5.5 * swell;
  let r = min(hw, hh);
  let q = p - c;
  let d = sd_pill(q, vec2f(hw, hh), r);

  let px = 1.0 / max(nsh.scale, 1.0);
  let mask = smoothstep(px, -px, d);
  let base_fg = sample_content(uv);

  let shadow_d = sd_pill(q - vec2f(0.0, 2.5 * lift), vec2f(hw, hh), r);
  let shadow_strength = select(0.14, 0.30, is_dark);
  let shadow_a = exp(-max(shadow_d, 0.0) * 0.34) * shadow_strength * lift * (1.0 - mask);
  let outside = over(base_fg, vec4f(0.0, 0.0, 0.0, shadow_a));
  if (mask <= 0.001) {
    return outside;
  }

  let inner = max(vec2f(hw, hh) - vec2f(r), vec2f(0.0));
  let rel = max(abs(q) - inner, vec2f(0.0));
  let rlen = length(rel);
  let raw_n = select(vec2f(0.0, 1.0), rel / max(rlen, 1e-4), rlen > 1e-4);
  let n = raw_n * vec2f(select(-1.0, 1.0, q.x >= 0.0), select(-1.0, 1.0, q.y >= 0.0));

  let bevel = min(hh * 0.78, 19.0);
  let t = clamp(-d / max(bevel, 1.0), 0.0, 1.0);
  let rim_slope = pow(max(1.0 - t, 0.0001), 2.1);

  let mag_pts = -q * (0.065 * lift);
  let refract_pts = -n * (rim_slope * 15.0 * lift);
  let disp_uv = (-n * (rim_slope * 2.4 * lift)) / size;

  let uv_bg = (p + refract_pts + mag_pts * 0.65) / size;
  let bg_r = sample_backdrop(uv_bg + disp_uv);
  let bg_g = sample_backdrop(uv_bg);
  let bg_b = sample_backdrop(uv_bg - disp_uv);
  let bg_rgb = vec3f(bg_r.r, bg_g.g, bg_b.b);
  let fallback_bg = select(vec3f(0.96, 0.95, 0.94), vec3f(0.16, 0.14, 0.13), is_dark);
  let bg_color = mix(fallback_bg, bg_rgb, clamp(bg_g.a, 0.0, 1.0));

  let uv_fg = (p + refract_pts * 0.62 + mag_pts) / size;
  let fg_r = sample_content(uv_fg + disp_uv * 0.5);
  let fg_g = sample_content(uv_fg);
  let fg_b = sample_content(uv_fg - disp_uv * 0.5);
  let fg_a = max(fg_g.a, max(fg_r.a, fg_b.a) * 0.65);

  let glass_wash = select(vec3f(1.0, 0.995, 0.99), vec3f(0.92, 0.95, 1.0), is_dark);
  var col = mix(bg_color, glass_wash, select(0.14, 0.07, is_dark) * lift);

  let dome_grad = clamp(-q.y / max(hh, 1.0), -1.0, 1.0);
  col = col
    + vec3f(max(dome_grad, 0.0) * select(0.12, 0.08, is_dark) * lift)
    - vec3f(max(-dome_grad, 0.0) * select(0.05, 0.10, is_dark) * lift);

  col = mix(col, vec3f(fg_r.r, fg_g.g, fg_b.b), fg_a);

  let light_dir = normalize(vec2f(-0.32, -0.95));
  let fresnel = pow(max(1.0 - t, 0.0001), 4.0) * lift;
  let spec_top = pow(max(dot(n, light_dir), 0.0001), 2.0) * smoothstep(3.2, 0.0, -d) * lift;
  let spec_bot = pow(max(dot(n, -light_dir), 0.0001), 2.4) * smoothstep(2.8, 0.0, -d) * lift;
  let rim_stroke = smoothstep(1.9, 0.3, abs(d + 0.65)) * lift;
  let spec_boost = fresnel * select(0.24, 0.16, is_dark)
    + spec_top * select(0.68, 0.46, is_dark)
    + spec_bot * select(0.32, 0.24, is_dark)
    + rim_stroke * select(0.45, 0.28, is_dark);
  col = clamp(col + vec3f(spec_boost), vec3f(0.0), vec3f(1.0));

  let dark_ring = smoothstep(2.4, 0.0, abs(d + 1.4)) * max(-dome_grad, 0.0) * select(0.08, 0.0, is_dark) * lift;
  col = max(col - vec3f(dark_ring), vec3f(0.0));

  let blend = mask * smoothstep(0.0, 0.14, lift);
  return over(vec4f(col, blend), outside);
}
`;

export interface LiquidTabItem {
  id: string;
  label: string;
  icon: IconName;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * Floating iOS 26-inspired Liquid Glass bottom dock: a draggable 3-tab glass capsule with live
 * optical refraction on the left paired with a detached circular search orb on the right.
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
  const shaderActive = signal(false);
  const position = createAnimatedValue(Math.max(0, p.selected));
  const dragLift = createAnimatedValue(0);
  const dragStretch = createAnimatedValue(0);

  let barRef: ViewRef | null = null;
  let barPageX = 0;
  let dragging = false;
  let grabOffset = 0;
  let lastPosition = Math.max(0, p.selected);
  let lastHovered = Math.max(0, p.selected);
  let syncedSelected = Math.max(0, p.selected);
  let lastActiveTapIndex = -1;
  let lastActiveTapAt = 0;
  let shaderGen = 0;

  const maxIndex = () => Math.max(1, p.items.length - 1);
  const tabWidth = () => width() / Math.max(1, p.items.length);
  const safeTabWidth = () => Math.max(1, tabWidth());

  // Gentle rubber-band past the left and right ends of the capsule.
  const clampedPos = computed(() => {
    const max = maxIndex();
    return position.interpolate({
      inputRange: [-0.8, 0, max, max + 0.8],
      outputRange: [-0.14, 0, max, max + 0.14],
      extrapolate: "clamp",
    });
  });

  const indicatorX = computed(() => clampedPos().mul(tabWidth()));
  const lensCenterX = computed(() => clampedPos().mul(tabWidth()).add(BAR_PAD + safeTabWidth() * 0.5));
  const restPillOpacity = computed(() =>
    shadersAvailable() && !reduceMotion()
      ? dragLift.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 0.12, 0], extrapolate: "clamp" })
      : 1,
  );
  const fallbackScaleX = computed(() =>
    shadersAvailable() ? 1 : dragLift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07], extrapolate: "clamp" }),
  );
  const fallbackScaleY = computed(() =>
    shadersAvailable() ? 1 : dragLift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.13], extrapolate: "clamp" }),
  );

  const dockTranslateY = computed(() => p.collapse.mul(LIQUID_DOCK_HEIGHT + safeArea().bottom + 24));
  const dockOpacity = computed(() => p.collapse.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 0.25, 0], extrapolate: "clamp" }));

  function engageShader() {
    if (!shadersAvailable() || reduceMotion()) return;
    shaderGen += 1;
    shaderActive.set(true);
  }

  function settleLift() {
    const gen = ++shaderGen;
    void dragStretch.spring(0, { stiffness: 360, damping: 28, mass: 1 });
    if (reduceMotion()) {
      dragLift.set(0);
      shaderActive.set(false);
      return;
    }
    void dragLift.spring(0, { stiffness: 360, damping: 28, mass: 1 }).then(() => {
      // Tear down the shader once the lens rests so idle scrolling pays zero GPU capture cost.
      if (shaderGen === gen && !dragging) shaderActive.set(false);
    });
  }

  function animateTo(index: number, pulseGlass: boolean) {
    lastPosition = index;
    lastHovered = index;
    if (reduceMotion()) {
      position.set(index);
      dragLift.set(0);
      return;
    }
    if (pulseGlass && shadersAvailable()) {
      const gen = ++shaderGen;
      shaderActive.set(true);
      void dragLift.timing(0.55, { duration: 95, easing: "easeOut" }).then(() => {
        if (shaderGen !== gen || dragging) return;
        settleLift();
      });
    }
    void position.spring(index, { stiffness: 420, damping: 32, mass: 1 });
  }

  effect(() => {
    if (p.selected < 0 || dragging || p.selected === syncedSelected) return;
    syncedSelected = p.selected;
    animateTo(p.selected, false);
  });

  function localX(pageX: number) {
    return pageX - barPageX - BAR_PAD;
  }

  function finishDrag(target: number) {
    dragging = false;
    const clampedTarget = clamp(target, 0, p.items.length - 1);
    position.set(clamp(lastPosition, -0.8, maxIndex() + 0.8));
    lastPosition = clampedTarget;
    syncedSelected = clampedTarget;
    void position.spring(clampedTarget, { stiffness: 420, damping: 32, mass: 1 });
    settleLift();
    if (clampedTarget !== p.selected) {
      if (clampedTarget !== lastHovered) Haptics.selection();
      lastHovered = clampedTarget;
      p.select(clampedTarget);
    }
  }

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const tw = tabWidth();
      if (tw <= 0) return;
      const x = localX(e.pageX);
      const activeCenter = (p.selected + 0.5) * tw;
      // Preserve grab point when touching the active pill; center directly under the finger otherwise.
      grabOffset = Math.abs(x - activeCenter) <= tw * 0.55 ? x - activeCenter : 0;
      lastHovered = clamp(p.selected, 0, p.items.length - 1);
      lastPosition = lastHovered;
    },
    onPanResponderMove: (e, g) => {
      const tw = tabWidth();
      if (tw <= 0) return;
      if (!dragging) {
        if (Math.abs(g.dx) < DRAG_THRESHOLD) return;
        dragging = true;
        lastActiveTapAt = 0;
        engageShader();
        Haptics.impact("light");
        if (reduceMotion()) dragLift.set(1);
        else void dragLift.spring(1, { stiffness: 380, damping: 25, mass: 1 });
      }
      const center = localX(e.pageX) - grabOffset;
      const raw = center / tw - 0.5;
      lastPosition = raw;
      position.set(raw);
      dragStretch.set(clamp(Math.abs(g.vx) / 1400, 0, 1));

      const hovered = clamp(Math.round(raw), 0, p.items.length - 1);
      if (hovered !== lastHovered) {
        lastHovered = hovered;
        Haptics.selection();
      }
    },
    onPanResponderRelease: (e, g) => {
      const tw = tabWidth();
      if (tw <= 0) return;
      if (!dragging) {
        if (Math.hypot(g.dx, g.dy) >= 16) return;
        const tapped = clamp(Math.floor(localX(e.pageX) / tw), 0, p.items.length - 1);
        if (tapped !== p.selected) {
          lastActiveTapAt = 0;
          syncedSelected = tapped;
          Haptics.selection();
          animateTo(tapped, true);
          p.select(tapped);
        } else {
          const now = Date.now();
          if (lastActiveTapIndex === tapped && now - lastActiveTapAt <= 380) {
            lastActiveTapAt = 0;
            Haptics.impact("light");
            p.onDoubleTapActive?.();
          } else {
            lastActiveTapIndex = tapped;
            lastActiveTapAt = now;
          }
        }
        return;
      }
      const flingBias = clamp((g.vx * 0.085) / tw, -0.65, 0.65);
      finishDrag(Math.round(lastPosition + flingBias));
    },
    onPanResponderTerminate: () => {
      if (dragging) finishDrag(p.selected);
    },
  });

  function measureBar(boundsWidth: number) {
    width.set(Math.max(0, boundsWidth - BAR_PAD * 2));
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
      style={{ height: LIQUID_DOCK_HEIGHT, ...glassSurface("floating") }}
      onLayout={e => measureBar(e.bounds.size.width)}
      {...pan.panHandlers}>
      <ShaderEffect
        class="flex-1 h-full flex-row items-center p-1"
        source={shaderActive() ? LIQUID_GLASS_LENS_SHADER : undefined}
        progress={dragLift}
        maxSampleOffset={LENS_OVERFLOW}
        uniforms={{
          lens_x: lensCenterX(),
          lens_w: safeTabWidth(),
          dark: colorScheme() === "dark" ? 1 : 0,
          stretch: dragStretch,
        }}>
        <View class="absolute left-1 inset-y-1 rounded-full pointer-events-none"
          style={{
            width: tabWidth(),
            opacity: restPillOpacity(),
            transform: [
              { translateX: indicatorX() },
              { scaleX: fallbackScaleX() },
              { scaleY: fallbackScaleY() },
            ],
            ...glassSurface("tab"),
          }} />
        <Each of={p.items}>{(item, i) => {
          const active = () => p.selected === i();
          const weight = computed(() => clampedPos().interpolate({
            inputRange: [i() - 0.55, i(), i() + 0.55],
            outputRange: [0, 1, 0],
            extrapolate: "clamp",
          }));
          const mutedWeight = computed(() => weight().interpolate({
            inputRange: [0, 1],
            outputRange: [1, 0],
            extrapolate: "clamp",
          }));
          return <View role="tab" accessibilityState={{ selected: active() }} accessibilityLabel={item().label}
            class="flex-1 h-full rounded-full items-center justify-center gap-0.5">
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
          </View>;
        }}</Each>
      </ShaderEffect>
    </View>
    <Button accessibilityLabel="搜索歌曲、歌手、歌单" onPress={p.onSearch}
      class={`shrink-0 rounded-full items-center justify-center active:opacity-65 ${focus}`}
      style={{ width: LIQUID_DOCK_HEIGHT, height: LIQUID_DOCK_HEIGHT, ...glassSurface("floating") }}>
      <Icon name="search" class="size-[21px]" color="foreground" />
    </Button>
  </View>;
}
