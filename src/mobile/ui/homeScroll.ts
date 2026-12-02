import { computed, createAnimatedValue, safeArea, token } from "nsh";

/** Each retained list drives its own header translation and refresh indicator on the native graph. */
export function createHomeScroll() {
  const y = createAnimatedValue(0);
  const translateY = computed(() => {
    const height = token("mobile-discover-bar-height");
    return y.interpolate({ inputRange: [0, height], outputRange: [0, -height], extrapolate: "clamp" });
  });
  return { y, translateY };
}

/** The safe area and both header rows scroll with the first item as one inset. */
export function homeContentInset() {
  return safeArea().top + token("mobile-discover-bar-height") + token("mobile-home-tabs");
}

/** A home tab keeps the same scroll binding while other tabs are visible. */
export type HomeScroll = ReturnType<typeof createHomeScroll>;
