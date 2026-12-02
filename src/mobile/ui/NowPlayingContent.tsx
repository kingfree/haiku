import { Text, token, View, windowSize } from "nsh";
import { Button } from "nsh/base";
import { NowPlayingLyrics } from "haiku/native";
import { likedTracks } from "../../state/collections";
import { artistCredit } from "../../state/home";
import { trackKey } from "../../state/playback";
import type { MobilePlayback } from "../playback";
import { Icon } from "../../ui/Icon";

/** Title and like state remain in the transport when swiping between artwork and lyrics. */
export function PlayerInfo(p: { player: MobilePlayback }) {
  const current = p.player.current, liked = likedTracks(p.player.core);
  const selected = () => !!current() && liked().has(trackKey(current()!));
  const line = { numberOfLines: 1, textOverflow: "ellipsis" } as const;
  const credit = () => [artistCredit(current()?.artists ?? []), current()?.album?.title].filter(Boolean).join(" · ");
  return <View class="flex-row items-center gap-3 shrink-0 px-(--mobile-player-inset)" style={{ marginBottom: windowSize().height <= 700 ? 12 : 25 }}>
    <View class="flex-1 min-w-0 gap-1.5">
      <Text class="text-mobile-player-ink font-semibold" style={{ numberOfLines: 2, textOverflow: "ellipsis", fontSize: Math.max(23, Math.min(29, windowSize().width * 0.0655)) }}>{current()?.title}</Text>
      <Text class="text-mobile-player-secondary" style={{ ...line, fontSize: token("mobile-player-body-size") }}>{credit()}</Text>
    </View>
    <Button class="size-(--mobile-touch-target) items-center justify-center active:opacity-60" accessibilityLabel={selected() ? "取消喜欢" : "喜欢"}
      selected={selected()} onPress={() => p.player.core.collections.setLiked(current()!)}><Icon name={selected() ? "harmonyosHeartFill" : "harmonyosHeart"} tint={token("mobile-player-ink")} /></Button>
  </View>;
}

/** Rust owns the lyric clock, scrolling, seeking and word highlighting. */
export function PlayerLyrics(p: { width: number }) {
  return <View class="h-full shrink-0 px-(--mobile-player-inset)" style={{ width: p.width, maskImage: `linear-gradient(to bottom, ${token("transparent")}, ${token("mobile-player-ink")} 15%, ${token("mobile-player-ink")} 83%, ${token("transparent")})` }}>
    <NowPlayingLyrics mode="full" class="flex-1" /></View>;
}
