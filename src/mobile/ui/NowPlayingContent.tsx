import { cleanup, createAnimatedValue, effect, reduceMotion, signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { NowPlayingArtwork, NowPlayingLyrics } from "haiku/native";
import { artistCredit } from "../../state/home";
import { trackKey } from "../../state/playback";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobilePlayback } from "../playback";

const oneLine = { numberOfLines: 1, textOverflow: "ellipsis" } as const;

function SongInfo(props: { player: MobilePlayback; compact?: boolean }) {
  const track = props.player.current;
  return <View class={props.compact ? "flex-1 min-w-0" : "flex-1 min-w-0 gap-(--mobile-player-artist-gap)"}>
    <Text class="text-mobile-player-ink font-semibold" style={{ ...oneLine,
      fontSize: token(props.compact ? "mobile-player-body-size" : "mobile-player-title-size") }}>{track()?.title}</Text>
    <Text class="text-mobile-player-secondary" style={{ ...oneLine,
      fontSize: token(props.compact ? "mobile-player-caption-size" : "mobile-player-body-size") }}>{artistCredit(track()?.artists ?? [])}</Text>
  </View>;
}

/** The cover and inline lyric share the same resolved artwork and cursor as the lyric page. */
export function PlayerCover(props: { player: MobilePlayback; width: number; showLyrics: () => void }) {
  const { core, current, playing } = props.player;
  const liked = signal(new Set(core.collections.likedKeys() as string[]));
  cleanup(core.collections.onLiked(keys => liked.set(new Set(keys as string[]))));
  const isLiked = () => !!current() && liked().has(trackKey(current()!));
  const scale = createAnimatedValue(playing() ? 1 : 0.92);
  effect(() => {
    const target = playing() ? 1 : 0.92;
    if (reduceMotion()) scale.set(target);
    else void scale.spring(target, { stiffness: 220, damping: 24 });
  });
  const height = signal(0), infoHeight = signal(0);
  const side = () => Math.max(0, Math.min(props.width - 2 * token("mobile-player-inset"),
    height() - infoHeight() - token("mobile-player-cover-gap")));
  return <View class="h-full shrink-0 items-center justify-center px-(--mobile-player-inset)" style={{ width: props.width }}
    onLayout={e => height.set(e.bounds.size.height)}>
    <View class="items-center justify-center rounded-(--mobile-player-cover-radius) bg-now-playing-surface"
      style={{ width: side(), height: side(), transform: [{ scale }], boxShadow: [{ x: 0, y: token("mobile-player-shadow-y"),
        blur: token("mobile-player-shadow-blur"), color: token("mobile-player-shadow") }] }}>
      <Icon name="music" tint={token("mobile-player-secondary")} />
      <View class="absolute inset-0 overflow-hidden rounded-(--mobile-player-cover-radius)"><NowPlayingArtwork /></View>
    </View>
    <View class="w-full mt-(--mobile-player-cover-gap)" onLayout={e => infoHeight.set(e.bounds.size.height)}>
      <View class="flex-row items-center">
        <SongInfo player={props.player} />
        <Button accessibilityLabel={isLiked() ? "取消收藏" : "收藏"} selected={isLiked()}
          class={`size-(--mobile-player-header) items-center justify-center active:opacity-75 ${focus}`}
          onPress={() => core.collections.setLiked(current()!)}>
          <Icon name={isLiked() ? "harmonyosHeartFill" : "harmonyosHeart"} class="size-(--mobile-player-icon)"
            tint={token(isLiked() ? "primary" : "mobile-player-ink")} />
        </Button>
      </View>
      <Button accessibilityLabel="查看歌词" onPress={props.showLyrics} class={`items-stretch active:opacity-75 ${focus}`}>
        <NowPlayingLyrics mode="preview" />
      </Button>
    </View>
  </View>;
}

/** The virtual lyric list owns manual scrolling, seeking, follow and word highlighting in Rust. */
export function PlayerLyrics(props: { player: MobilePlayback; width: number }) {
  const height = signal(0);
  const mask = () => {
    if (!height()) return undefined;
    const edge = Math.min(50, token("mobile-player-fade") * 100 / height());
    const clear = token("transparent"), solid = token("mobile-player-ink");
    return `linear-gradient(to bottom, ${clear} 0%, ${solid} ${edge}%, ${solid} ${100-edge}%, ${clear} 100%)`;
  };
  return <View class="h-full shrink-0 px-(--mobile-player-inset)" style={{ width: props.width }}>
    <View class="flex-row items-center gap-(--mobile-player-thumb-gap)">
      <View class="size-(--mobile-player-thumb) items-center justify-center rounded-(--mobile-player-thumb-radius) bg-now-playing-surface overflow-hidden">
        <Icon name="music" tint={token("mobile-player-secondary")} /><NowPlayingArtwork />
      </View>
      <SongInfo player={props.player} compact />
    </View>
    <View class="flex-1 min-h-0" style={{ maskImage: mask() }} onLayout={e => height.set(e.bounds.size.height)}>
      <NowPlayingLyrics mode="full" class="flex-1 min-h-0" />
    </View>
  </View>;
}
