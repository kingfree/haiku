import { colorScheme, computed, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import type { Core } from "haiku/native";
import { playlistCoverSky } from "../../state/playlistColors";
import type { PluginPlaylistItem } from "../../state/pluginPlaylists";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { playlistBandPalette } from "../../ui/theme/palette";
import { ShelfCover } from "./ShelfCover";
import { resultText } from "./TrackRow";

const band = "relative ml-(--mobile-page-inset) mb-(--mobile-playlist-row-gap) h-(--mobile-playlist-row-height) overflow-hidden";
const cover = "relative shrink-0 size-(--mobile-playlist-row-height) overflow-hidden";
const oneLine = { numberOfLines: 1, textOverflow: "ellipsis" } as const;

function fallbackSeed(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0;
  return hash;
}

function metadata(item: PluginPlaylistItem) {
  const parts = [];
  if (item.trackCount != null) parts.push(`${item.trackCount} 首`);
  const n = item.playCount;
  if (n != null) {
    if (n >= 1e8) parts.push(`${+(n / 1e8).toFixed(1)}亿播放`);
    else if (n >= 1e4) parts.push(`${+(n / 1e4).toFixed(1)}万播放`);
    else parts.push(`${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} 播放`);
  }
  if (item.owned != null) parts.push(item.owned ? "自建" : "收藏");
  if (item.year != null) parts.push(String(item.year));
  if (item.offline) parts.push("离线");
  return parts.join(" · ");
}

/** One full-bleed playlist band, with separate targets for opening the detail and starting playback. */
export function PlaylistBandRow(p: {
  core: Core; item: PluginPlaylistItem; index: number; keyword: string; busy: boolean; open: () => void; play: () => void;
}) {
  const sky = playlistCoverSky(p.core, () => p.item);
  const colors = computed(() => {
    const dark = colorScheme() === "dark", ink = sky()?.[dark ? "dark" : "light"].ink ?? null;
    return playlistBandPalette(ink, token("background"), dark, ink ? p.index : fallbackSeed(p.item.id));
  });
  const description = () => p.item.description || p.item.subtitle;
  const text = (value: string) => resultText(value, p.keyword, colors().highlight ?? token("primary"));
  return <View class={band}>
    <Button accessibilityLabel={p.item.title} onPress={p.open} class={`flex-1 flex-row items-stretch active:opacity-80 ${focus}`}>
      <View class={cover}>
        <ShelfCover src={p.item.cover} class="absolute inset-0" fallback="playlist" placeholder={{ background: colors().bandStart, ink: token("muted-foreground") }} />
        <View class="absolute inset-y-0 right-0 w-(--mobile-playlist-bleed-width) pointer-events-none"
          style={{ backgroundImage: `linear-gradient(to right, ${colors().bandStart}00, ${colors().bandStart})` }} />
        <View class="absolute right-0 bottom-0 w-(--mobile-playlist-sleeve-width) h-(--mobile-playlist-sleeve-height) overflow-hidden pointer-events-none">
          <View class="absolute inset-y-0 left-[9px] right-[-10px]" style={{ backgroundColor: colors().sleeveBg, transform: [{ skewX: "-36deg" }] }} />
          <Text class="absolute right-[7px] bottom-1 font-mono text-xs font-bold" style={{ color: colors().sleeveInk }}>{String(p.index + 1).padStart(2, "0")}</Text>
        </View>
      </View>
      <View class="flex-1 min-w-0 pl-[14px] pr-4 py-[11px]" style={{
        backgroundImage: `linear-gradient(to right, ${colors().bandStart} 0%, ${colors().bandMid} 52%, ${colors().bandStart}00 100%)` }}>
        <Text class="font-bold text-foreground" style={{ fontSize: token("mobile-playlist-title-size"), lineHeight: token("mobile-playlist-title-line"),
          numberOfLines: 2, textOverflow: "ellipsis" }}>{text(p.item.title)}</Text>
        <If when={!!p.item.creator}><Text class="mt-1.5 text-xs font-medium text-foreground/75" style={{ ...oneLine, lineHeight: 14 }}>{text(p.item.creator!)}</Text></If>
        <If when={!!description()}><Text class="mt-1 pr-9 text-muted-foreground" style={{ ...oneLine, fontSize: token("mobile-feed-artist-size"), lineHeight: 13 }}>{text(description()!)}</Text></If>
        <View class="flex-1" />
        <View class="shrink justify-center pr-9 h-(--mobile-playlist-play-size)" style={{ minHeight: 13 }}>
          <Text class="font-mono text-muted-foreground" style={{ ...oneLine, fontSize: token("mobile-feed-artist-size"), lineHeight: 13 }}>{metadata(p.item)}</Text>
        </View>
      </View>
    </Button>
    <Button accessibilityLabel={`播放${p.item.title}`} disabled={p.busy} onPress={p.play}
      hitSlop={(token("mobile-touch-target") - token("mobile-playlist-play-size")) / 2}
      class={`absolute bottom-[11px] right-4 size-(--mobile-playlist-play-size) items-center justify-center rounded-full bg-muted active:opacity-60 disabled:opacity-40 ${focus}`}>
      <Icon name="play" color="foreground" class="size-(--mobile-playlist-play-icon)" /></Button>
  </View>;
}

/** Five right-bleed bands reserve the same cover and text geometry as live results. */
export function PlaylistBandSkeleton() {
  return <View accessibilityLabel="正在加载歌单"><Each of={[0, 1, 2, 3, 4]}>{i =>
    <View class={`${band} flex-row ${i() % 2 ? "bg-muted" : "bg-mobile-group-surface"}`}>
      <View class={`${cover} bg-muted-foreground/15`} />
      <View class="flex-1 justify-center pl-[14px] pr-4 gap-2"><View class="w-4/5 h-4 bg-muted-foreground/20" />
        <View class="w-1/2 h-3 bg-muted-foreground/15" /><View class="w-2/3 h-3 bg-muted-foreground/10" /></View>
    </View>}
  </Each></View>;
}
