import { pixelRatio, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import type { PluginPlaylistItem } from "../../state/pluginPlaylists";
import { Icon } from "../../ui/Icon";
import { ShelfCover } from "./ShelfCover";

const line = { numberOfLines: 1, textOverflow: "ellipsis" } as const;

/** A record peeks out of the artwork sleeve, with an angled corner tag marking ownership. */
export function PlaylistSleeve(p: { item: PluginPlaylistItem; open: () => void; play: () => void; busy: boolean }) {
  const meta = () => [p.item.trackCount == null ? "" : p.item.trackCount + " 首", p.item.creator, p.item.offline ? "已离线收藏" : ""].filter(Boolean).join(" · ");
  const owner = () => p.item.owned == null ? "" : p.item.owned ? "自建歌单" : "收藏歌单";
  return <View class="h-(--mobile-playlist-row-height) mx-(--mobile-page-inset) flex-row items-center gap-2 border-b border-border">
    <Button class="flex-1 h-full min-w-0 flex-row items-center gap-3.5 active:opacity-60"
      accessibilityLabel={owner() ? `${p.item.title}，${owner()}` : p.item.title} onPress={p.open}>
      <View class="shrink-0 w-(--mobile-record-width) h-(--mobile-record-cover) justify-center">
        <View class="absolute right-0 size-(--mobile-record-disc) rounded-full bg-mobile-record items-center justify-center border border-muted">
          <View class="size-14 rounded-full border border-mobile-record-groove items-center justify-center"><View class="size-10 rounded-full border border-mobile-record-groove" /></View>
        </View>
        <ShelfCover src={p.item.cover} class="size-(--mobile-record-cover) rounded-(--radius-inset)" />
        <If when={p.item.owned != null}>
          <View class={`absolute -top-1 -left-1 h-(--mobile-playlist-tag-height) px-1.5 rounded items-center justify-center pointer-events-none ${p.item.owned ? "bg-primary" : "bg-mobile-playlist-tag-surface"}`}
            style={{
              rotate: "-11deg",
              borderWidth: p.item.owned ? 0 : 1 / pixelRatio(),
              borderColor: token("mobile-home-tab-edge"),
              boxShadow: [{ x: 0, y: 2, blur: 6, color: token("mobile-glass-shadow") }],
            }}>
            <Text class={p.item.owned ? "font-semibold text-primary-foreground" : "font-semibold text-secondary-foreground"}
              style={{ fontSize: token("mobile-playlist-tag-size"), lineHeight: token("mobile-playlist-tag-size") }}>
              {p.item.owned ? "自建" : "收藏"}
            </Text>
          </View>
        </If>
      </View>
      <View class="flex-1 min-w-0 gap-1">
        <Text class="font-semibold text-foreground" style={{ ...line, numberOfLines: 2, fontSize: token("mobile-playlist-title-size") }}>{p.item.title}</Text>
        <Text class="text-xs text-muted-foreground" style={line}>{meta()}</Text>
        <If when={!!(p.item.subtitle || p.item.description)}><Text class="text-xs text-muted-foreground opacity-80" style={line}>{p.item.subtitle || p.item.description}</Text></If>
      </View>
    </Button>
    <Button accessibilityLabel={"播放" + p.item.title} disabled={p.busy} class="size-(--mobile-touch-target) -mr-2 items-center justify-center active:opacity-60" onPress={p.play}>
      <View class="size-(--mobile-playlist-play-size) rounded-full border border-border items-center justify-center"><Icon name="play" small /></View>
    </Button>
  </View>;
}
