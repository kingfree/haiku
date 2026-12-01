import { createMotion, List, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { Sheet } from "./kit";
import { ProgressRing } from "haiku/native";
import { artistCredit } from "../../state/home";
import type { MobilePlayback } from "../playback";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { ToastOutlet } from "../../ui/Toaster";
import { glassSurface } from "./glassSurface";
import { ShelfCover } from "./ShelfCover";
import { TrackRow } from "./TrackRow";

const control = `relative size-(--mobile-mini-control-size) shrink-0 rounded-full items-center justify-center active:opacity-75 ${focus}`;
const hitInset = () => (token("mobile-touch-target") - token("mobile-mini-control-size")) / 2;

/** Native looping spinner shared by the two transports. */
export function BufferingIcon(props: { large?: boolean }) {
  const spin = createMotion({ enter: "spin" });
  return <View style={spin.style}><Icon name="sync" class={props.large ? "size-(--mobile-player-play-icon)" : "size-(--mobile-mini-icon-size)"}
    tint={token(props.large ? "mobile-player-on-play" : "foreground")} /></View>;
}

/** The artwork and text open the full player independently of the three controls. */
export function MiniPlayer(props: { player: MobilePlayback; onOpen: () => void }) {
  const { current, playing, buffering, core, command, queueOpen } = props.player;
  return <If when={!!current()}>
    <View class="absolute left-(--mobile-tabbar-inset) right-(--mobile-tabbar-inset) h-(--mobile-mini-height) rounded-full flex-row items-center pl-(--mobile-mini-inset-left) pr-(--mobile-mini-inset-right) gap-(--mobile-card-gap)"
      style={{ ...glassSurface(), bottom: token("mobile-tabbar-gap") + token("mobile-tabbar-height") + token("mobile-mini-gap"),
        marginBottom: "env(safe-area-inset-bottom)" }}>
      <Button accessibilityLabel="打开正在播放" onPress={props.onOpen}
        class={`flex-1 min-w-0 min-h-(--mobile-touch-target) flex-row items-center gap-(--mobile-card-gap) active:opacity-75 ${focus}`}>
      <ShelfCover src={current()?.cover} class="size-(--mobile-mini-cover-size) rounded-full" />
      <View class="flex-1 min-w-0 gap-(--mobile-track-text-gap)">
        <Text class="font-medium text-foreground" style={{ fontSize: token("mobile-track-title-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>{current()?.title}</Text>
        <Text class="text-muted-foreground" style={{ fontSize: token("mobile-shelf-caption-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>{artistCredit(current()!.artists)}</Text>
      </View>
      </Button>
      <View class="flex-row items-center gap-(--mobile-mini-control-gap)">
        <Button class={control} hitSlop={hitInset()} accessibilityLabel={playing() || buffering() ? "暂停" : "播放"}
          onPress={() => void command(core.player.toggle())}>
          <View class="absolute inset-0 pointer-events-none"><ProgressRing diameter={token("mobile-mini-control-size")}
            lineWidth={token("mobile-mini-ring-width")} trackColor={token("border")} progressColor={token("primary")} /></View>
          <If when={buffering()}><BufferingIcon /></If>
          <If when={!buffering()}><Icon name={playing() ? "pause" : "play"} class="size-(--mobile-mini-icon-size)" /></If>
        </Button>
        <Button class={control} hitSlop={hitInset()} accessibilityLabel="下一首" onPress={() => void command(core.player.next())}>
          <Icon name="skipNext" class="size-(--mobile-mini-icon-size)" />
        </Button>
        <Button class={control} hitSlop={hitInset()} accessibilityLabel="播放队列" onPress={() => queueOpen.set(true)}>
          <Icon name="playlist" class="size-(--mobile-mini-icon-size)" />
        </Button>
      </View>
    </View>
  </If>;
}

/** Both queue buttons open this one sheet above the current transport. */
export function PlaybackQueue(props: { player: MobilePlayback }) {
  const { core, queue, index, queueOpen: open, command } = props.player;
  return <Sheet list title={`播放队列 · ${queue().length} 首`} open={open()} close={() => open.set(false)}
    trailing={<Button class="size-11 items-center justify-center active:opacity-60" accessibilityLabel="关闭队列" onPress={() => open.set(false)}>
      <Icon name="close" class="size-5" /></Button>}>
    <List class="flex-1" each={queue()} estimatedItemSize={token("mobile-track-height")} initialScrollIndex={Math.max(0, index())}>
      {(track, i) => <TrackRow track={track()} playing={index() === i()} trailing="play" onPlay={() => void command(core.player.jump(i()))} />}
    </List>
    <If when={open()}><ToastOutlet /></If>
  </Sheet>;
}
