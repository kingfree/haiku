import { createAnimatedValue, safeArea, signal, token, type ScrollEvent } from "nsh";

/**
 * Each retained list drives its own backplate and refresh indicator on the native graph. Only crossing the
 * pin threshold reaches JS, which switches the header to its compact layout.
 */
export function createHomeScroll() {
  const y = createAnimatedValue(0), pinned = signal(false);
  const onScroll = (e: ScrollEvent) => pinned.set(e.offset.y > token("mobile-discover-bar-fade"));
  return { y, pinned, onScroll };
}

/** The layout switch needs only a coarse position, so the list reports a few times per second instead of every frame. */
export const homeScrollThrottle = 64;

/** The safe area, both pinned header rows and the backplate's room below the tabs sit above the first item as one inset. */
export function homeContentInset() {
  return safeArea().top + token("mobile-discover-bar-height") + token("mobile-home-tabs") + token("mobile-home-header-bottom");
}

/** A home tab keeps the same scroll binding while other tabs are visible. */
export type HomeScroll = ReturnType<typeof createHomeScroll>;
