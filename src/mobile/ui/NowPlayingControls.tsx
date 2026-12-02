import { Image, safeArea, token, View, windowSize } from "nsh";
import { Button } from "nsh/base";
import { NowPlayingSeekBar } from "haiku/native";
import play from "../../../assets/icons/play-solid.svg";
import pause from "../../../assets/icons/pause-solid.svg";
import previous from "../../../assets/icons/skip-prev-solid.svg";
import next from "../../../assets/icons/skip-next-solid.svg";
import sequential from "../../../assets/icons/harmonyos-order-play.svg";
import repeatOne from "../../../assets/icons/harmonyos-repeat-1.svg";
import repeatAll from "../../../assets/icons/harmonyos-repeat.svg";
import shuffle from "../../../assets/icons/harmonyos-shuffle.svg";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobilePlayback } from "../playback";
import { BufferingIcon } from "./MiniPlayer";

const modes = {
  sequential: { icon: sequential, label: "顺序播放", next: "repeatAll" },
  repeatOne: { icon: repeatOne, label: "单曲循环", next: "shuffle" },
  shuffle: { icon: shuffle, label: "随机播放", next: "sequential" },
  repeatAll: { icon: repeatAll, label: "列表循环", next: "repeatOne" },
};
const button = `min-w-(--mobile-touch-target) min-h-(--mobile-player-header) items-center justify-center active:opacity-75 ${focus}`;

/** Shared bottom controls for the cover and lyrics pages. */
export function NowPlayingControls(props: { player: MobilePlayback }) {
  const { playing, buffering, mode, core, command, queueOpen } = props.player;
  return <View class="shrink-0 px-(--mobile-player-inset)" style={{ paddingBottom: safeArea().bottom + Math.max(10, Math.min(32, windowSize().height * 0.035)) }}>
    <NowPlayingSeekBar />
    <View class="flex-row items-center justify-between -mx-2" style={{ marginTop: Math.max(10, Math.min(23, windowSize().height * 0.024)) }}>
      <Button class={button} accessibilityLabel={`播放模式，当前${modes[mode()].label}`} onPress={() => void command(core.player.setMode(modes[mode()].next))}>
        <Image class="size-(--mobile-player-icon)" src={modes[mode()].icon} style={{ tintColor: token(mode() === "sequential" ? "mobile-player-secondary" : "mobile-player-ink") }} />
      </Button>
      <Button class={button} accessibilityLabel="上一首" onPress={() => void command(core.player.previous())}>
        <Image src={previous} class="size-(--mobile-player-skip-icon)" style={{ tintColor: token("mobile-player-ink") }} />
      </Button>
      <Button class={button} accessibilityLabel={playing() || buffering() ? "暂停" : "播放"} onPress={() => void command(core.player.toggle())}>
        <View class={`rounded-full bg-mobile-player-ink items-center justify-center ${windowSize().height <= 700 ? "size-14" : "size-(--mobile-player-play-size)"}`}>
          <If when={buffering()}><BufferingIcon large /></If>
          <If when={!buffering()}><Image src={playing() ? pause : play} class="size-(--mobile-player-play-icon)" style={{ marginLeft: playing() ? 0 : 3, tintColor: token("mobile-player-shade-bottom") }} /></If>
        </View>
      </Button>
      <Button class={button} accessibilityLabel="下一首" onPress={() => void command(core.player.next())}>
        <Image src={next} class="size-(--mobile-player-skip-icon)" style={{ tintColor: token("mobile-player-ink") }} />
      </Button>
      <Button class={button} accessibilityLabel="播放队列" onPress={() => queueOpen.set(true)}>
        <Icon name="playlist" class="size-(--mobile-player-icon)" tint={token("mobile-player-secondary")} />
      </Button>
    </View>
  </View>;
}
