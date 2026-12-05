import { computed, Image, pixelRatio, safeArea, signal, Text, token, View, windowSize, type AnimatedValue, type JSX } from "nsh";
import { Button as Pressable } from "nsh/base";
import { focus } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import type { PlaylistDetailPalette } from "./detailPalette";
import { ShelfCover } from "./ShelfCover";

function heroDissolveGradient(palette: PlaylistDetailPalette) {
  const [s0, s1, s2, s3, s4, s5] = palette.heroStops;
  return `linear-gradient(to bottom, ${s0} 0%, ${s1} 24%, ${s2} 48%, ${s3} 70%, ${s4} 86%, ${s5} 100%)`;
}

/** A tactile pill action matching the cover-derived detail palette. */
export function HeroAction(p: {
  title: string; icon?: IconName; iconOnly?: boolean; selected?: boolean; disabled?: boolean;
  colors: { background: string; foreground: string; border?: string }; onPress: () => void;
}) {
  return <Pressable accessibilityLabel={p.title} selected={p.selected} disabled={p.disabled} onPress={p.onPress}
    class={`${p.iconOnly ? "size-(--mobile-touch-target) shrink-0" : "flex-1 h-(--mobile-touch-target) px-4"} rounded-full flex-row items-center justify-center gap-1.5 active:opacity-70 disabled:opacity-40 ${focus}`}
    style={{
      backgroundColor: p.colors.background,
      borderWidth: p.colors.border ? 1 / pixelRatio() : 0,
      borderColor: p.colors.border,
    }}>
    <If when={!!p.icon}><Icon name={p.icon!} class="size-4" tint={p.colors.foreground} /></If>
    <If when={!p.iconOnly}><Text class="text-sm font-semibold" style={{ color: p.colors.foreground, numberOfLines: 1 }}>{p.title}</Text></If>
  </Pressable>;
}

/** Scroll-linked sticky bar and frosted back button tinted to the detail page's cover palette. */
export function DetailStickyBar(p: {
  title: string; scroll: AnimatedValue; palette: PlaylistDetailPalette; back: () => void;
}) {
  const barVisible = computed(() => p.scroll.interpolate({
    inputRange: [150, 225], outputRange: [0, 1], extrapolate: "clamp",
  }));
  const backScale = computed(() => barVisible().mul(token("mobile-detail-back-collapsed-size") / token("mobile-detail-back-size") - 1).add(1));
  return <View class="absolute inset-x-0 top-0 justify-end" style={{
    pointerEvents: "box-none",
    height: safeArea().top + token("mobile-detail-bar-height"),
  }}>
    <View class="absolute inset-0 justify-end pointer-events-none" style={{ opacity: barVisible() }}>
      <View class="absolute inset-0" style={{
        backdropFilter: "blur(24px)",
        backgroundColor: p.palette.barSurface,
        borderBottomWidth: 1 / pixelRatio(),
        borderColor: p.palette.divider,
      }} />
      <View class="h-(--mobile-detail-bar-height) px-(--mobile-detail-bar-title-inset) items-center justify-center">
        <Text class="w-full text-center font-semibold" style={{
          color: p.palette.foreground,
          fontSize: token("mobile-detail-bar-title-size"),
          numberOfLines: 1,
          textOverflow: "ellipsis",
        }}>{p.title}</Text>
      </View>
    </View>
    <View class="h-(--mobile-detail-bar-height) pl-(--mobile-detail-back-inset) items-start justify-center" style={{ pointerEvents: "box-none" }}>
      <Pressable accessibilityLabel="返回" onPress={p.back} hitSlop={(token("mobile-touch-target") - token("mobile-detail-back-size")) / 2}
        class={`size-(--mobile-detail-back-size) rounded-full items-center justify-center active:opacity-60 ${focus}`}>
        <View class="absolute inset-0 rounded-full pointer-events-none" style={{
          backdropFilter: "blur(18px)",
          backgroundColor: p.palette.backSurface,
          borderWidth: 1 / pixelRatio(),
          borderColor: p.palette.divider,
          transform: [{ scale: backScale() }],
        }} />
        <Icon name="left" class="size-5" tint={p.palette.foreground} />
      </Pressable>
    </View>
  </View>;
}

/** Atmospheric blurred cover halo behind a sculpted framed cover, centered metadata, and action bar. */
export function DetailHero(p: {
  title: string; origin: string; logo?: string; count: string; description?: string;
  cover?: string; art?: JSX.Element; palette: PlaylistDetailPalette; round?: boolean; children: JSX.Element;
}) {
  const expanded = signal(false);
  const coverSize = () => Math.min(204, Math.max(168, Math.round(windowSize().width * 0.48)));
  const topInset = () => safeArea().top + token("mobile-detail-bar-height") + 8;
  const backdropHeight = () => topInset() + coverSize() + 148;
  const metaLine = () => [p.origin, p.count].filter(Boolean).join(" · ");
  const radius = () => p.round ? coverSize() / 2 : 16;

  return <View class="relative">
    <View class="absolute inset-x-0 top-0 overflow-hidden pointer-events-none" style={{ height: backdropHeight() }}>
      <View class="absolute inset-0" style={{
        filter: "blur(32px) saturate(1.25)",
        opacity: p.palette.backdropOpacity,
        transform: [{ scale: 1.25 }],
      }}>
        <If when={!!p.art} else={<ShelfCover src={p.cover} class="absolute inset-0" />}>{p.art}</If>
      </View>
      <View class="absolute inset-0" style={{ backgroundImage: heroDissolveGradient(p.palette) }} />
    </View>
    <View class="px-(--mobile-page-inset) items-center" style={{ paddingTop: topInset(), paddingBottom: 18 }}>
      <View style={{
        width: coverSize(),
        height: coverSize(),
        borderRadius: radius(),
        boxShadow: [{ x: 0, y: 12, blur: 28, color: p.palette.coverShadow }],
      }}>
        <View class="size-full overflow-hidden" style={{
          borderRadius: radius(),
          borderWidth: 1 / pixelRatio(),
          borderColor: p.palette.coverBorder,
        }}>
          <If when={!!p.art} else={<ShelfCover src={p.cover} class="size-full" fallback={p.round ? "user" : "music"} />}>{p.art}</If>
        </View>
      </View>
      <View class="mt-5 w-full items-center gap-1.5">
        <Text role="header" class="w-full text-center font-bold" style={{
          color: p.palette.foreground,
          fontSize: 21,
          lineHeight: 28,
          numberOfLines: 2,
          textOverflow: "ellipsis",
        }}>{p.title}</Text>
        <View class="flex-row items-center justify-center gap-1.5 px-2">
          <If when={!!p.logo}><Image src={p.logo!} class="size-3.5 rounded" /></If>
          <Text class="shrink text-center tabular-nums" style={{
            color: p.palette.muted,
            fontSize: token("mobile-body-size"),
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}>{metaLine()}</Text>
        </View>
        <If when={!!p.description}>
          <Pressable accessibilityLabel={expanded() ? "收起简介" : "展开简介"} onPress={() => expanded.set(!expanded())}
            class={`mt-1 w-full px-2 py-0.5 active:opacity-70 ${focus}`}>
            <Text class="w-full text-center" style={{
              color: p.palette.muted,
              fontSize: token("mobile-body-size"),
              lineHeight: 19,
              opacity: 0.88,
              numberOfLines: expanded() ? undefined : 2,
              textOverflow: "ellipsis",
            }}>{p.description}</Text>
          </Pressable>
        </If>
      </View>
      <View class="mt-5 w-full flex-row items-center gap-2.5">{p.children}</View>
    </View>
    <View class="mx-(--mobile-page-inset) mb-1.5" style={{ height: 1 / pixelRatio(), backgroundColor: p.palette.divider }} />
  </View>;
}
