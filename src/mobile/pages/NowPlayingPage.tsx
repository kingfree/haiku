import { cleanup, computed, createAnimatedValue, platform, reduceMotion, safeArea, signal, Text, token, View, windowSize, type PanEvent } from "nsh";
import { Button } from "nsh/base";
import { BackHandler } from "nsh/mobile";
import { NowPlayingArtwork, NowPlayingBackdrop } from "haiku/native";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobilePlayback } from "../playback";
import { playerInfo, PlayerInfo, PlayerLyrics } from "../ui/NowPlayingContent";
import { NowPlayingControls, PlayButton } from "../ui/NowPlayingControls";

const tabs = ["封面", "歌词"];

/** A shell overlay with two full-width pages beneath a fixed tab bar. */
export function NowPlayingPage(props: {
  player: MobilePlayback;
  onClose: () => void;
  onCoveredChange?: (covered: boolean) => void;
}) {
  let closing = false, mounted = true, dragging = false;
  const page = signal(0), width = signal(windowSize().width);
  const pagerBaseX = createAnimatedValue(0), pagerDragX = createAnimatedValue(0);
  const drag = createAnimatedValue(0), presence = createAnimatedValue(0);
  const pagerRawX = pagerBaseX.add(pagerDragX);
  const pagerX = computed(() => {
    const w = Math.max(1, width());
    return pagerRawX.interpolate({ inputRange: [-w, 0], outputRange: [-w, 0], extrapolate: "clamp" });
  });
  const progress = computed(() => {
    const w = Math.max(1, width());
    return pagerX().interpolate({ inputRange: [-w, 0], outputRange: [1, 0], extrapolate: "clamp" });
  });
  const available = signal(0);
  const info = playerInfo(props.player);
  const header = () => safeArea().top + token("mobile-player-header");
  const stride = () => token("mobile-player-tab-width") + token("mobile-player-tab-gap");
  const indicator = computed(() => progress().mul(stride()));
  const translate = computed(() => presence.mul(-1).add(1).mul(windowSize().height).add(drag));
  void presence.timing(1, { duration: reduceMotion() ? 0 : 320, easing: "easeOut" }).then(({ finished }) => {
    if (finished && mounted && !closing && !dragging) props.onCoveredChange?.(true);
  });

  function close() {
    if (closing) return;
    closing = true;
    props.onCoveredChange?.(false);
    void presence.timing(0, { duration: 240, easing: "easeIn" }).then(({ finished }) => {
      if (finished && mounted) props.onClose();
    });
  }
  cleanup(() => {
    mounted = false;
    props.onCoveredChange?.(false);
  });
  if (platform.os === "android") cleanup(BackHandler.on("press", () => { close(); return true; }));
  function startDrag() {
    dragging = true;
    props.onCoveredChange?.(false);
  }
  function release(e: PanEvent) {
    dragging = false;
    if (!e.cancelled && (e.translation.y > token("mobile-player-dismiss-distance") || e.velocity.y > 900)) close();
    else void drag.spring(0, { stiffness: 280, damping: 30 }).then(({ finished }) => {
      if (finished && mounted && !closing && !dragging) props.onCoveredChange?.(true);
    });
  }
  function goToPage(index: number, animated = true) {
    pagerDragX.set(0);
    const target = -index * width();
    if (!animated || reduceMotion()) pagerBaseX.set(target);
    else void pagerBaseX.spring(target, { stiffness: 360, damping: 34, mass: 1 });
  }
  function select(index: number) {
    page.set(index);
    goToPage(index);
  }
  function endPagePan(e: PanEvent) {
    const w = Math.max(1, width());
    const start = page();
    const cur = Math.max(-w, Math.min(0, -start * w + e.translation.x));
    pagerBaseX.set(cur);
    pagerDragX.set(0);
    let next = start;
    if (!e.cancelled) {
      if (start === 0 && (e.translation.x < -w * 0.25 || e.velocity.x < -420)) next = 1;
      else if (start === 1 && (e.translation.x > w * 0.25 || e.velocity.x > 420)) next = 0;
    }
    page.set(next);
    goToPage(next);
  }
  function resize(next: number) {
    if (next > 0 && next !== width()) {
      width.set(next);
      goToPage(page(), false);
    }
  }
  // Fail horizontal page swipes quickly on vertical motion (`failOffsetY: 8`) so diagonal thumb
  // drift while scrolling lyrics never wobbles or steals the gesture into the cover/lyrics pager.
  const pagerActivation = () => ({
    activeOffsetX: 22,
    failOffsetY: 8,
    direction: (page() === 0 ? "left" : "right") as "left" | "right",
  });
  return <View class="absolute inset-0 overflow-hidden bg-mobile-player-shade-bottom"
    pan={{ y: drag }} panActivation={{ direction: "down", activeOffsetY: 16, failOffsetX: 12 }} onPanStart={startDrag} onPanEnd={release}
    style={reduceMotion() ? { opacity: presence } : { transform: [{ translateY: translate() }] }}>
    <View class="absolute inset-0 overflow-hidden" onLayout={e => resize(e.bounds.size.width)}
      pan={{ x: pagerDragX }} panActivation={pagerActivation()} onPanEnd={endPagePan}>
      <View class="h-full flex-row items-stretch" style={{ width: width() * 2, transform: [{ translateX: pagerX() }] }}>
        <View class="h-full shrink-0 overflow-hidden" style={{ width: width() }}>
          <View class="absolute inset-0 pointer-events-none"><NowPlayingBackdrop header={header()} available={available()} lyrics={false} /></View>
          <View class="absolute inset-0 pointer-events-none"><NowPlayingArtwork header={header()} available={available()} /></View>
          <View class="shrink-0" style={{ height: header() }} />
          <View class="flex-1" onLayout={e => available.set(e.bounds.size.height)} />
          <PlayerInfo info={info} />
          <NowPlayingControls player={props.player} active={page() === 0} />
        </View>
        <View class="h-full shrink-0 overflow-hidden" style={{ width: width() }}>
          <View class="absolute inset-0 pointer-events-none"><NowPlayingBackdrop header={header()} available={available()} lyrics /></View>
          <View class="shrink-0" style={{ height: header() }} />
          <PlayerInfo info={info} lyrics />
          <PlayerLyrics />
          <View class="absolute right-(--mobile-player-inset)" style={{ bottom: safeArea().bottom + 24 }}>
            <PlayButton player={props.player} compact />
          </View>
        </View>
      </View>
    </View>
    <View class="absolute inset-x-0 h-(--mobile-player-header) flex-row items-center justify-between px-4"
      style={{ top: safeArea().top, pointerEvents: "box-none" }}>
      <Button accessibilityLabel="收起正在播放" onPress={close}
        class={`size-(--mobile-player-header) items-center justify-center active:opacity-75 ${focus}`}>
        <Icon name="down" class="size-(--mobile-player-icon)" tint={token(page() === 1 ? "mobile-player-lyric-ink" : "mobile-player-header-ink")} />
      </Button>
      <View class="flex-row items-center" style={{ pointerEvents: "box-none" }}>
        <Each of={tabs}>{(label, index) => <Button accessibilityLabel={label()} selected={page() === index()}
          onPress={() => select(index())}
          class={`h-(--mobile-player-header) w-(--mobile-player-tab-width) items-center justify-center active:opacity-75 ${focus}`}
          style={{ marginLeft: index() ? token("mobile-player-tab-gap") : 0 }}>
          <Text class={page() === index()
            ? (page() === 1 ? "font-semibold text-mobile-player-lyric-ink" : "font-semibold text-mobile-player-header-ink")
            : (page() === 1 ? "text-mobile-player-lyric-inactive" : "text-mobile-player-header-inactive")}
            style={{ fontSize: token("mobile-player-tab-size"), numberOfLines: 1 }}>{label()}</Text>
        </Button>}</Each>
        <View class={`absolute rounded-full pointer-events-none w-(--mobile-player-indicator-width) h-(--mobile-player-indicator-height) ${page() === 1 ? "bg-mobile-player-lyric-ink" : "bg-mobile-player-header-ink"}`}
          style={{ left: (token("mobile-player-tab-width") - token("mobile-player-indicator-width")) / 2,
            top: (token("mobile-player-header") + token("mobile-player-tab-size")) / 2 + token("mobile-player-indicator-gap"),
            transform: [{ translateX: indicator() }] }} />
      </View>
      <View class="size-(--mobile-player-header) pointer-events-none" />
    </View>
  </View>;
}
