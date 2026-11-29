import { cleanup, colorScheme, context, effect, nativeComponent, platform, signal, token, View, type JSX } from "nsh";
import { currentWindow, isAvailable as desktopAvailable, titleBar } from "nsh/desktop";
import { Button as BaseButton } from "nsh/base";
import { Icon, type IconName } from "./Icon";
import { Tooltip } from "./Surfaces";

/** One geometry policy for the main window and the settings surface. */
export const chromeHeight = () => Math.max(token("toolbar-height"), titleBar().height);
/** Linux draws the window itself on a transparent surface, so it rounds its own corners
 * (square while maximized or full screen, where the window meets the screen edges). */
export const roundedWindow = () => desktopAvailable && platform.os === "linux";
/** The class a window's root takes to round its corners (call while rendering). */
export function windowCorners() {
  const win = currentWindow();
  return () => roundedWindow() && (win.state()?.mode ?? "normal") === "normal" ? "overflow-hidden rounded-(--window-radius)" : "";
}
export function ShellFrame(props: { children?: JSX.Element }) {
  const corners = windowCorners();
  return <View class={`flex-1 flex-row bg-sidebar ${corners()}`}>{props.children}</View>;
}
export function ShellSidebar(props: { children?: JSX.Element; class?: string }) {
  return <View class={`shrink-0 bg-sidebar ${props.class ?? ""}`} style={{ width: token("sidebar-width") }}>{props.children}</View>;
}
export function SidebarChrome(props: { children?: JSX.Element }) {
  // Only macOS keeps the traffic lights in the sidebar; elsewhere the sidebar starts at the top.
  // The first group label's glyph tops sit level with the middle of the content's top bar (the
  // search field's center line); ~3pt is the label's half-leading above its glyphs.
  if (platform.os !== "macos") return <View class="shrink-0" style={{ height: token("navigation-bar-height") / 2 - 3 }} />;
  return <View class="shrink-0 flex-row items-center justify-between pr-2 mb-(--sidebar-top-gap)"
    style={{ height: chromeHeight() }} desktop={{ windowDrag: true }}>
    <View class="shrink-0" style={{ width: titleBar().left }} />
    <View class="flex-row items-center">{props.children}</View>
  </View>;
}
export function SidebarSearch(props: { children?: JSX.Element }) {
  return <View class="shrink-0 px-2 pb-(--sidebar-search-gap)">{props.children}</View>;
}
export function WindowPanel(props: { children?: JSX.Element }) {
  return <View class="flex-1 min-w-0 min-h-0 overflow-hidden bg-background">{props.children}</View>;
}
export function ShellToolbar(props: { children?: JSX.Element; testID?: string }) {
  return <View testID={props.testID} class="shrink-0 flex-row items-center justify-end gap-2 pl-(--content-inset-left) pr-(--content-inset-right)"
    style={{ height: chromeHeight() }} desktop={{ windowDrag: true }}>{props.children}</View>;
}
/** AppKit's live within-window blur; registered only on macOS. */
export const GlassSurface = nativeComponent<{ radius: number; dark: boolean; material?: "header" | "popover" }>(
  "haiku.GlassSurface", { props: ["radius", "dark", "material"] },
);
/** Shared frosted glass fill for top navigation bar controls (buttons, search, source capsule). */
export function NavigationControlBackdrop(props: { pill?: boolean }) {
  const macos = platform.os === "macos";
  const radiusClass = props.pill ? "rounded-full" : "rounded-(--radius)";
  const radius = () => props.pill ? token("source-chip-height") / 2 : token("radius");
  return <View class={`absolute inset-0 overflow-hidden ${radiusClass} pointer-events-none`}>
    <If when={macos}>
      <GlassSurface class="absolute inset-0 pointer-events-none" radius={radius()} material="popover" dark={colorScheme() === "dark"} />
    </If>
    <View class={`absolute inset-0 ${props.pill ? "bg-source-chip-accent-tint" : "bg-source-chip-tint"} transition-colors duration-200 ease-out motion-reduce:transition-none group-active:bg-muted group-selected:bg-accent`} />
  </View>;
}
export const NavigationLayoutContext = context<{
  inset: () => number;
  /** Whether a page's content has scrolled beneath the bar; pages report false when inactive. */
  report: (page: object, scrolled: boolean) => void;
  /** Whether a page draws a backdrop behind the bar; the bar's glass then follows `offset`. */
  backdrop: (page: object, shown: boolean) => void;
  /** A page's scroll offset near the top (0..NAVIGATION_GLASS_RANGE), reported while it changes. */
  offset: (page: object, offset: number) => void;
} | undefined>(undefined);

/** A list reaches behind the toolbar while its leading space scrolls with its content. */
export function NavigationScrollArea(props: { children?: JSX.Element }) {
  const layout = NavigationLayoutContext();
  return <View class="flex-1 min-h-0" style={{ marginTop: -(layout?.inset() ?? 0) }}>{props.children}</View>;
}
export function NavigationScrollHeader(props: { children?: JSX.Element; class?: string }) {
  const layout = NavigationLayoutContext();
  return <View class={props.class} style={{ paddingTop: layout?.inset() ?? 0 }}>{props.children}</View>;
}
/** Returns the setter a page's list calls with "has my content left the top?". */
export function navigationScroll(active: () => boolean) {
  const layout = NavigationLayoutContext(), page = {}, scrolled = signal(false);
  effect(() => layout?.report(page, active() && scrolled()));
  cleanup(() => layout?.report(page, false));
  return (value: boolean) => scrolled.set(value);
}

/** Scroll distance over which the bar's glass fades in on a backdrop page. */
export const NAVIGATION_GLASS_RANGE = 64;
/** The active page draws a backdrop behind the bar: the bar is clear at the top, and its usual
 * glass fades in with the scroll distance itself (not a timed switch), so there is no moment
 * where white glass visibly snaps on or off over the backdrop. */
export function navigationBackdrop(shown: () => boolean) {
  const layout = NavigationLayoutContext(), page = {};
  effect(() => layout?.backdrop(page, shown()));
  cleanup(() => layout?.backdrop(page, false));
}
/** Returns the setter a backdrop page's list calls with its offset near the top. */
export function navigationOffset(active: () => boolean) {
  const layout = NavigationLayoutContext(), page = {}, offset = signal(0);
  effect(() => layout?.offset(page, active() ? offset() : 0));
  cleanup(() => layout?.offset(page, 0));
  return (value: number) => offset.set(value);
}

/** The content's top bar. It carries the content's own colour, so it only reads as a bar once
 * something scrolls beneath it: on macOS that content shows through a blur, and a hairline appears. */
export function NavigationBar(props: { children?: JSX.Element; floating: boolean; scrolled: boolean; backdrop?: boolean; offset?: number }) {
  const glass = () => props.floating && props.backdrop;
  return <View testID="navigation-bar"
    class={`${props.floating ? "absolute top-0 inset-x-0" : "shrink-0"} flex-row items-center gap-(--navigation-button-gap) px-(--content-inset-left)`}
    style={{ height: token("navigation-bar-height") }}
    desktop={{ windowDrag: true }}>
    {/* On a backdrop page the glass tracks the scroll distance, so it has no timed transition. */}
    <View class="absolute inset-0 overflow-hidden pointer-events-none"
      style={{ opacity: glass() ? Math.min(1, Math.max(0, (props.offset ?? 0) / NAVIGATION_GLASS_RANGE)) : 1 }}>
      <If when={props.floating}>
        <GlassSurface class="absolute inset-0 pointer-events-none" radius={0} material="header" dark={colorScheme() === "dark"} />
      </If>
      <View class={`absolute inset-0 ${props.floating ? "bg-navigation-backdrop-tint" : "bg-background"}`} />
      <If when={props.floating && !glass()}>
        <View class="absolute inset-0 bg-background transition-opacity duration-200 motion-reduce:transition-none"
          style={{ opacity: props.scrolled ? 0 : 1 }} />
      </If>
    </View>
    <View testID="navigation-bar-divider" class="absolute bottom-0 inset-x-0 h-px bg-navigation-backdrop-border transition-opacity duration-200 motion-reduce:transition-none pointer-events-none"
      style={{ opacity: props.scrolled ? 1 : 0 }} />
    {props.children}
  </View>;
}

/** Window controls the app draws itself on Linux, where the native layer empties GTK's own
 * (platform/gtk_controls.rs); Windows' caption buttons and macOS' traffic lights stay native. */
export const drawsWindowControls = () => desktopAvailable && platform.os === "linux";
function WindowControl(props: { icon: IconName; label: string; small?: boolean; onPress: () => void; testID: string }) {
  return <BaseButton testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress}
    tooltip={<Tooltip label={props.label} />}
    class="size-(--compact-control-height) items-center justify-center rounded-(--radius) active:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
    <Icon name={props.icon} class={props.small ? "size-3" : "size-4"} color="foreground" />
  </BaseButton>;
}
export function WindowControls(props: { onClose: () => void }) {
  const win = currentWindow();
  const maximized = () => win.state()?.mode === "maximized";
  return <View class="shrink-0 flex-row items-center gap-1">
    <WindowControl testID="window-minimize" icon="minus" label="最小化" onPress={() => win.minimize()} />
    <WindowControl testID="window-maximize" icon="square" small label={maximized() ? "还原" : "最大化"}
      onPress={() => win.setMode(maximized() ? "normal" : "maximized")} />
    <WindowControl testID="window-close" icon="close" label="关闭" onPress={props.onClose} />
  </View>;
}
