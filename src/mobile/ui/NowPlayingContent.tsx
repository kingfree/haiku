import { computed, Text, token, View, windowSize } from "nsh";
import { Button } from "nsh/base";
import { NowPlayingLyrics } from "haiku/native";
import { likedTracks } from "../../state/collections";
import { artistCredit } from "../../state/home";
import { trackKey } from "../../state/playback";
import type { MobilePlayback } from "../playback";
import { Icon } from "../../ui/Icon";

/** Both pages observe the same song and one subscription to liked tracks. */
export function playerInfo(player: MobilePlayback) {
  const current = player.current, liked = likedTracks(player.core);
  const selected = computed(() => !!current() && liked().has(trackKey(current()!)));
  const credit = computed(() => [artistCredit(current()?.artists ?? []), current()?.album?.title].filter(Boolean).join(" · "));
  return { current, selected, credit, toggleLike: () => player.core.collections.setLiked(current()!) };
}

/** Song metadata sits above the cover controls or in the fixed heading above the lyrics. */
export function PlayerInfo(p: { info: ReturnType<typeof playerInfo>; lyrics?: boolean }) {
  return <View class={`flex-row items-center gap-3 shrink-0 px-(--mobile-player-inset) ${p.lyrics ? "mt-2 mb-3" : ""}`}
    style={p.lyrics ? undefined : { marginBottom: windowSize().height <= 700 ? 12 : 25 }}>
    <View class={`flex-1 min-w-0 ${p.lyrics ? "gap-0.5" : "gap-1.5"}`}>
      <Text class={`${p.lyrics ? "text-mobile-player-lyric-ink" : "text-mobile-player-ink"} font-semibold`} style={{ numberOfLines: p.lyrics ? 1 : 2, textOverflow: "ellipsis",
        fontSize: p.lyrics ? token("mobile-player-lyric-title-size") : Math.max(23, Math.min(29, windowSize().width * 0.0655)) }}>{p.info.current()?.title}</Text>
      <Text class={p.lyrics ? "text-mobile-player-lyric-secondary" : "text-mobile-player-secondary"} style={{ numberOfLines: 1, textOverflow: "ellipsis", fontSize: token("mobile-player-body-size") }}>{p.info.credit()}</Text>
    </View>
    <Button class={`size-(--mobile-touch-target) items-center justify-center active:opacity-60 ${p.lyrics ? "-mr-2" : ""}`}
      accessibilityLabel={p.info.selected() ? "取消喜欢" : "喜欢"} selected={p.info.selected()} onPress={p.info.toggleLike}>
      <Icon name={p.info.selected() ? "harmonyosHeartFill" : "harmonyosHeart"} tint={token(p.lyrics ? "mobile-player-lyric-ink" : "mobile-player-ink")} /></Button>
  </View>;
}

/** Rust owns the lyric clock, scrolling, seeking and word highlighting. */
export function PlayerLyrics() {
  return <View class="flex-1 min-h-0 px-(--mobile-player-inset)" style={{ maskImage: `linear-gradient(to bottom, ${token("transparent")}, ${token("mobile-player-ink")} 15%, ${token("mobile-player-ink")} 83%, ${token("transparent")})` }}>
    <NowPlayingLyrics mode="full" class="flex-1" /></View>;
}
