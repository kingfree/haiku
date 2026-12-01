import { pixelRatio, platform, token, type ViewStyle } from "nsh";

function supportsBackdropBlur() {
  if (platform.os === "android") return Number(platform.version) >= 31;
  if (platform.os !== "web") return platform.os === "ios" || platform.os === "macos";
  const { CSS } = globalThis as { CSS?: { supports(property: string, value: string): boolean } };
  return CSS?.supports("backdrop-filter", "blur(24px)") || CSS?.supports("-webkit-backdrop-filter", "blur(24px)");
}

const blur = supportsBackdropBlur();
const backdropFilter = "blur(24px)";

/** The system glass material shared by sticky headers and floating controls. */
export function glassMaterial(): ViewStyle {
  return {
    glassEffect: "regular", backdropFilter,
    backgroundColor: token(blur ? "mobile-tabbar-surface" : "mobile-group-surface"),
  };
}

/** A flat bar uses a single physical pixel to separate scrolling content from its controls. */
export function topBarMaterial(page: "discover" | "detail"): ViewStyle {
  const material = page === "discover" ? glassMaterial() : {
    backdropFilter, backgroundColor: token(blur ? "mobile-detail-bar-surface" : "background"),
  };
  return { ...material, borderBottomWidth: 1 / pixelRatio(), borderColor: token("border") };
}

/** Adds the edge highlight and shadow of a floating surface. */
export function glassSurface(): ViewStyle {
  return {
    ...glassMaterial(),
    borderWidth: 1, borderColor: token("mobile-tabbar-highlight"),
    boxShadow: [{ x: 0, y: token("mobile-glass-shadow-offset"), blur: token("mobile-glass-shadow-blur"),
      color: token("mobile-tabbar-shadow") }],
  };
}
