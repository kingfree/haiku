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

/** The cover transport and floating lyrics control use the same playback and buffering state. */
export function PlayButton(p: { player: MobilePlayback; compact?: boolean }) {
  const { playing, buffering, core, command } = p.player;
  const glyphTint = () => token(p.compact ? "mobile-player-lyric-surface" : "mobile-player-shade-bottom");
  return <Button class={button} accessibilityLabel={playing() || buffering() ? "暂停" : "播放"} onPress={() => void command(core.player.toggle())}>
    <View class={`rounded-full items-center justify-center ${p.compact ? "bg-mobile-player-lyric-ink size-(--mobile-player-lyric-play-size)" : `bg-mobile-player-transport-ink ${windowSize().height <= 700 ? "size-14" : "size-(--mobile-player-play-size)"}`}`}>
      <If when={buffering()} else={<Image src={playing() ? pause : play}
        class={p.compact ? "size-(--mobile-player-lyric-play-icon)" : "size-(--mobile-player-play-icon)"}
        style={{ marginLeft: playing() ? 0 : p.compact ? 2 : 3, tintColor: glyphTint() }} />}>
        <BufferingIcon large tint={glyphTint()} />
      </If>
    </View>
  </Button>;
}

/** The cover page owns seeking, playback order and queue navigation. */
export function NowPlayingControls(props: { player: MobilePlayback; active?: boolean }) {
  const { mode, core, command, queueOpen } = props.player;
  return <View class="shrink-0 px-(--mobile-player-inset)" style={{ paddingBottom: safeArea().bottom + Math.max(10, Math.min(32, windowSize().height * 0.035)) }}>
    {/* The seek bar consumes its raw touch stream while the responder keeps the pager from intercepting the drag. */}
    <View onStartShouldSetResponder={() => true} onResponderGrant={() => true} onResponderTerminationRequest={() => false}>
      <NowPlayingSeekBar active={props.active ?? true} />
    </View>
    <View class="flex-row items-center justify-between -mx-2" style={{ marginTop: Math.max(10, Math.min(23, windowSize().height * 0.024)) }}>
      <Button class={button} accessibilityLabel={`播放模式，当前${modes[mode()].label}`} onPress={() => void command(core.player.setMode(modes[mode()].next))}>
        <Image class="size-(--mobile-player-icon)" src={modes[mode()].icon} style={{ tintColor: token(mode() === "sequential" ? "mobile-player-transport-secondary" : "mobile-player-transport-ink") }} />
      </Button>
      <Button class={button} accessibilityLabel="上一首" onPress={() => void command(core.player.previous())}>
        <Image src={previous} class="size-(--mobile-player-skip-icon)" style={{ tintColor: token("mobile-player-transport-ink") }} />
      </Button>
      <PlayButton player={props.player} />
      <Button class={button} accessibilityLabel="下一首" onPress={() => void command(core.player.next())}>
        <Image src={next} class="size-(--mobile-player-skip-icon)" style={{ tintColor: token("mobile-player-transport-ink") }} />
      </Button>
      <Button class={button} accessibilityLabel="播放队列" onPress={() => queueOpen.set(true)}>
        <Icon name="playlist" class="size-(--mobile-player-icon)" tint={token("mobile-player-transport-secondary")} />
      </Button>
    </View>
  </View>;
}
