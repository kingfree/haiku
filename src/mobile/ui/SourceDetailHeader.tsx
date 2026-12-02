import { Text, token, View } from "nsh";
import { Button } from "nsh/base";
import type { createSourceDetail } from "../../state/sourceDetail";
import { focus } from "../../ui/Button";
import type { MobileCard } from "../tabs";
import { CardShelf } from "./CardShelf";
import type { PlaylistDetailPalette } from "./detailPalette";
import { DetailHero } from "./DetailHero";
import { Button as Action, ListMessage } from "./kit";
import { TrackRowSkeleton } from "./TrackRow";

/** The detail placeholder shares its cover and song dimensions with loaded content. */
export function SourceDetailSkeleton() {
  return <View accessibilityLabel="正在加载详情"><View class="h-(--mobile-cover-hero) bg-muted" />
    <View class="px-(--mobile-page-inset) pt-4 gap-2"><View class="w-1/2 h-(--mobile-detail-title) rounded-lg bg-muted" />
      <View class="w-4/5 h-(--mobile-shelf-caption-size) rounded-full bg-muted" />
      <Each of={[0, 1, 2, 3]}>{() => <TrackRowSkeleton />}</Each></View></View>;
}

/** Cover, collection controls and artist albums scroll as the song list's header. */
export function SourceDetailHeader(props: {
  detail: ReturnType<typeof createSourceDetail>; title: string; cover?: string;
  source: { title: string; logo?: string }; save: () => void; artist: boolean; tint: string; palette?: PlaylistDetailPalette; open: (item: MobileCard) => void;
}) {
  const d = props.detail, info = d.info;
  const count = () => d.total() ?? d.tracks().length;
  const countText = () => d.total() == null && d.next() ? `已加载 ${count()} 首` : `${count()} 首`;
  const pill = () => props.palette ? "compact" as const : true;
  const tracksDisabled = () => d.busy() || (!d.tracks().length && !d.next());
  const metadata = () => [props.source.title, info()?.creator || info()?.subtitle, info()?.extra?.playCount != null ? `${info()!.extra!.playCount} 次播放` : null, info()?.year]
    .filter(Boolean).join(" · ");
  return <View><DetailHero title={props.title} cover={props.cover} palette={props.palette} tint={props.tint} count={countText()}
    origin={metadata()} logo={props.source.logo} description={info()?.description}>
      <View class={props.palette ? "shrink-0" : "flex-1"}><Action pill={pill()} title="播放全部" variant="primary" colors={props.palette?.primary} disabled={tracksDisabled()} onPress={() => void d.act(() => d.play(false, true))} /></View>
      <View class={props.palette ? "shrink-0" : "flex-1"}><Action pill={pill()} title="存入歌单" variant="secondary" colors={props.palette?.secondary} disabled={tracksDisabled()} onPress={props.save} /></View>
      <If when={d.canFavorite()}><Action pill={pill()} title={d.favoriteId() ? "取消收藏歌单" : "收藏歌单"}
        iconOnly={d.favoriteId() ? "bookmarkCheck" : "bookmark"} selected={!!d.favoriteId()}
        colors={d.favoriteId() ? props.palette?.primary : props.palette?.secondary} disabled={d.busy()} onPress={() => void d.act(() => d.setFavorite(!d.favoriteId()))} /></If>
    </DetailHero>
    <If when={props.artist && (d.albums().length > 0 || !!d.albumNext())}>
      <View class="mt-(--mobile-detail-heading-top) mb-(--mobile-shelf-heading-gap) px-(--mobile-page-inset) flex-row justify-between items-center">
        <Text class="font-semibold text-foreground" style={{ fontSize: token("mobile-shelf-heading-size") }}>专辑</Text>
        <If when={!!d.albumNext()}><Button disabled={d.busy()} class={`h-(--mobile-touch-target) justify-center ${focus}`}
          onPress={() => void d.act(d.moreAlbums)}><Text class="text-primary" style={{ fontSize: token("mobile-shelf-caption-size") }}>加载更多专辑</Text></Button></If>
      </View>
      <CardShelf cards={d.albums()} kind="albums" open={props.open} />
    </If>
    <If when={!d.tracks().length && !d.next()}><ListMessage title="暂无曲目" /></If>
  </View>;
}
