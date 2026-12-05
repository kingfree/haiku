import { cleanup, computed, createAnimatedValue, platform, reduceMotion, safeArea, Scroll, signal, Text, token, View, windowSize, type PanEvent, type ScrollRef } from "nsh";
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
export function NowPlayingPage(props: { player: MobilePlayback; onClose: () => void }) {
  let pager: ScrollRef | undefined, closing = false, mounted = true;
  const page = signal(0), width = signal(windowSize().width);
  const offset = createAnimatedValue(0), drag = createAnimatedValue(0), presence = createAnimatedValue(0);
  const progress = computed(() => offset.interpolate({ inputRange: [0, width()], outputRange: [0, 1], extrapolate: "clamp" }));
  const available = signal(0);
  const info = playerInfo(props.player);
  const header = () => safeArea().top + token("mobile-player-header");
  const stride = () => token("mobile-player-tab-width") + token("mobile-player-tab-gap");
  const indicator = computed(() => progress().mul(stride()));
  const translate = computed(() => presence.mul(-1).add(1).mul(windowSize().height).add(drag));
  void presence.timing(1, { duration: 320, easing: "easeOut" });

  function close() {
    if (closing) return;
    closing = true;
    void presence.timing(0, { duration: 240, easing: "easeIn" }).then(({ finished }) => {
      if (finished && mounted) props.onClose();
    });
  }
  cleanup(() => { mounted = false; });
  if (platform.os === "android") cleanup(BackHandler.on("press", () => { close(); return true; }));
  function release(e: PanEvent) {
    if (!e.cancelled && (e.translation.y > token("mobile-player-dismiss-distance") || e.velocity.y > 900)) close();
    else void drag.spring(0, { stiffness: 280, damping: 30 });
  }
  function select(index: number) {
    page.set(index);
    pager?.scrollTo({ x: width() * index, animated: !reduceMotion() });
  }
  function resize(next: number) {
    if (next > 0 && next !== width()) {
      width.set(next);
      pager?.scrollTo({ x: next * page(), animated: false });
    }
  }
  return <View class="absolute inset-0 overflow-hidden bg-mobile-player-shade-bottom"
    pan={{ y: drag }} panActivation={{ direction: "down", activeOffsetY: 16, failOffsetX: 12 }} onPanEnd={release}
    style={reduceMotion() ? { opacity: presence } : { transform: [{ translateY: translate() }] }}>
    <View class="absolute inset-0 pointer-events-none" style={{
      backgroundImage: `linear-gradient(to bottom, ${token("mobile-player-shade-top")}, ${token("mobile-player-shade-bottom")})` }} />
    <Scroll horizontal pagingEnabled scrollbar={false} class="absolute inset-0" contentClass="flex-row items-stretch"
      ref={r => { pager = r; }} onLayout={e => resize(e.bounds.size.width)} scrollValue={offset}
      onScrollEnd={e => page.set(Math.min(1, Math.max(0, Math.round(e.offset.x / width()))))}>
      <View class="h-full shrink-0 overflow-hidden" style={{ width: width() }}>
        <View class="absolute inset-0 pointer-events-none"><NowPlayingBackdrop header={header()} available={available()} lyrics={false} /></View>
        <View class="absolute inset-0 pointer-events-none"><NowPlayingArtwork header={header()} available={available()} /></View>
        <View class="shrink-0" style={{ height: header() }} />
        <View class="flex-1" onLayout={e => available.set(e.bounds.size.height)} />
        <PlayerInfo info={info} />
        <NowPlayingControls player={props.player} />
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
    </Scroll>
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
