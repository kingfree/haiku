import { Image, safeArea, token, View } from "nsh";
import { Button } from "nsh/base";
import { NowPlayingSeekBar } from "haiku/native";
import sequential from "../../../assets/icons/harmonyos-order-play.svg";
import repeatOne from "../../../assets/icons/harmonyos-repeat-1.svg";
import repeatAll from "../../../assets/icons/harmonyos-repeat.svg";
import shuffle from "../../../assets/icons/harmonyos-shuffle.svg";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobilePlayback } from "../playback";
import { BufferingIcon } from "./MiniPlayer";

const modes = {
  sequential: { icon: sequential, label: "顺序播放", next: "repeatOne" },
  repeatOne: { icon: repeatOne, label: "单曲循环", next: "shuffle" },
  shuffle: { icon: shuffle, label: "随机播放", next: "sequential" },
  repeatAll: { icon: repeatAll, label: "列表循环", next: "repeatOne" },
};
const button = `flex-1 min-h-(--mobile-player-header) items-center justify-center active:opacity-75 ${focus}`;

/** Shared bottom controls for the cover and lyrics pages. */
export function NowPlayingControls(props: { player: MobilePlayback }) {
  const { playing, buffering, mode, core, command, queueOpen } = props.player;
  return <View class="shrink-0 px-(--mobile-player-inset)" style={{ paddingBottom: safeArea().bottom + token("mobile-player-bottom") }}>
    <NowPlayingSeekBar />
    <View class="flex-row items-center mt-(--mobile-player-control-gap)">
      <Button class={button} accessibilityLabel={`播放模式，当前${modes[mode()].label}`} onPress={() => void command(core.player.setMode(modes[mode()].next))}>
        <Image class="size-(--mobile-player-icon)" src={modes[mode()].icon} style={{ tintColor: token(mode() === "sequential" ? "mobile-player-secondary" : "mobile-player-ink") }} />
      </Button>
      <Button class={button} accessibilityLabel="上一首" onPress={() => void command(core.player.previous())}>
        <Icon name="skipPrev" class="size-(--mobile-player-skip-icon)" tint={token("mobile-player-ink")} />
      </Button>
      <Button class={button} accessibilityLabel={playing() || buffering() ? "暂停" : "播放"} onPress={() => void command(core.player.toggle())}>
        <View class="size-(--mobile-player-play-size) rounded-full bg-mobile-player-ink items-center justify-center">
          <If when={buffering()}><BufferingIcon large /></If>
          <If when={!buffering()}><Icon name={playing() ? "pause" : "play"} class="size-(--mobile-player-play-icon)" tint={token("mobile-player-on-play")} /></If>
        </View>
      </Button>
      <Button class={button} accessibilityLabel="下一首" onPress={() => void command(core.player.next())}>
        <Icon name="skipNext" class="size-(--mobile-player-skip-icon)" tint={token("mobile-player-ink")} />
      </Button>
      <Button class={button} accessibilityLabel="播放队列" onPress={() => queueOpen.set(true)}>
        <Icon name="playlist" class="size-(--mobile-player-icon)" tint={token("mobile-player-ink")} />
      </Button>
    </View>
  </View>;
}
