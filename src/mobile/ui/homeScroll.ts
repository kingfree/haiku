import { createAnimatedValue, safeArea, signal, type ScrollEvent } from "nsh";

/**
 * Each retained home list drives its own top backplate, refresh indicator, and bottom dock
 * collapse state. Scrolling down tucks the floating tab bar away; scrolling up brings it back.
 */
export function createHomeScroll() {
  const y = createAnimatedValue(0), collapsed = signal(false);
  let anchorY = 0;
  let lastY = 0;
  function onScroll(e: ScrollEvent) {
    const cur = Math.max(0, e.offset.y);
    if (cur < 44) {
      collapsed.set(false);
      anchorY = cur;
      lastY = cur;
      return;
    }
    const goingDown = cur > lastY;
    const wasGoingDown = lastY > anchorY;
    if (goingDown !== wasGoingDown) anchorY = lastY;
    const travel = cur - anchorY;
    if (travel > 22 && !collapsed()) collapsed.set(true);
    else if (travel < -14 && collapsed()) collapsed.set(false);
    lastY = cur;
  }
  function reset() {
    collapsed.set(false);
    anchorY = lastY;
  }
  return { y, collapsed, onScroll, reset };
}

/** Coarse scroll reporting keeps JS overhead negligible while staying responsive to flicks. */
export const homeScrollThrottle = 48;

/** Height of the single-row editorial home header, including the top safe area. */
export function homeHeaderHeight() {
  return safeArea().top + 52;
}

/** Top padding for home lists beneath the single-row glass header. */
export function homeContentInset() {
  return homeHeaderHeight() + 4;
}

/** A home tab keeps the same scroll binding while other tabs are visible. */
export type HomeScroll = ReturnType<typeof createHomeScroll>;
