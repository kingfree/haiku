import { Image, safeArea, signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import type { createSourceDetail } from "../../state/sourceDetail";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobileCard } from "../tabs";
import { CardShelf } from "./CardShelf";
import { ShelfCover } from "./ShelfCover";
import { TrackRowSkeleton } from "./TrackRow";

/** The detail placeholder shares its cover and song dimensions with loaded content. */
export function SourceDetailSkeleton() {
  return <View accessibilityLabel="正在加载详情" class="px-(--mobile-page-inset)"
    style={{ paddingTop: safeArea().top + token("mobile-detail-cover-top") }}>
    <View class="flex-row items-center gap-(--mobile-detail-info-gap) mb-(--mobile-detail-heading-top)">
      <View class="size-(--mobile-detail-cover-size) rounded-(--mobile-detail-cover-radius) bg-muted" />
      <View class="flex-1 gap-(--mobile-label-gap)">
        <View class="h-(--mobile-shelf-heading-size) rounded-full bg-muted" />
        <View class="w-2/3 h-(--mobile-shelf-caption-size) rounded-full bg-muted" />
      </View>
    </View>
    <Each of={[0, 1, 2, 3, 4, 5]}>{() => <TrackRowSkeleton />}</Each>
  </View>;
}

/** Cover, collection controls and artist albums scroll as the song list's header. */
export function SourceDetailHeader(props: {
  detail: ReturnType<typeof createSourceDetail>; title: string; cover?: string;
  artist: boolean; tint: string; open: (item: MobileCard) => void;
}) {
  const d = props.detail, info = d.info, expanded = signal(false);
  const count = () => d.total() ?? d.tracks().length;
  const countText = () => d.total() == null && d.next() ? `已加载 ${count()} 首` : `${count()} 首`;
  const metadata = () => [countText(), info()?.extra?.playCount != null ? `${info()!.extra!.playCount} 次播放` : null, info()?.year]
    .filter(Boolean).join(" · ");
  return <View class="relative" style={{ paddingTop: safeArea().top + token("mobile-detail-cover-top") }}>
    <View class="absolute inset-0 pointer-events-none" style={{ opacity: token("mobile-detail-tint-opacity"),
      backgroundImage: `linear-gradient(to bottom, ${props.tint}, ${token("transparent")})` }} />
    <View class="px-(--mobile-page-inset)">
      <View class="flex-row items-center gap-(--mobile-detail-info-gap)">
        <View class="shrink-0 size-(--mobile-detail-cover-size) rounded-(--mobile-detail-cover-radius)" style={{ boxShadow: [{ x: 0, y: 1, blur: 6, color: token("mobile-kit-shadow") }] }}>
          <ShelfCover src={props.cover} class="size-full rounded-(--mobile-detail-cover-radius)" />
        </View>
        <View class="flex-1 min-w-0">
          <Text class="font-semibold text-foreground" style={{ fontSize: token("mobile-shelf-heading-size"), numberOfLines: 3,
            textOverflow: "ellipsis" }}>{props.title}</Text>
          <If when={!!info()?.creator}>
            <View class="mt-(--mobile-detail-creator-top) flex-row items-center gap-(--mobile-label-gap)">
              <View class="size-(--mobile-detail-avatar-size) items-center justify-center rounded-full overflow-hidden bg-muted">
                <If when={!!info()?.extra?.creatorAvatar}>
                  <Image src={info()!.extra!.creatorAvatar!} class="size-full" style={{ objectFit: "cover" }} />
                </If>
                <If when={!info()?.extra?.creatorAvatar}><Icon name="user" small color="muted-foreground" /></If>
              </View>
              <Text class="flex-1 text-muted-foreground" style={{ fontSize: token("mobile-shelf-caption-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>{info()?.creator}</Text>
            </View>
          </If>
          <Text class="mt-(--mobile-detail-meta-gap) text-muted-foreground" style={{ fontSize: token("mobile-shelf-caption-size") }}>{metadata()}</Text>
        </View>
      </View>
      <If when={!!info()?.description}>
        <Button accessibilityLabel={expanded() ? "收起简介" : "展开简介"} onPress={() => expanded.set(!expanded())}
          class={`mt-(--mobile-detail-info-gap) items-stretch active:opacity-60 ${focus}`}>
          <Text class="text-muted-foreground" style={{ fontSize: token("mobile-shelf-caption-size"),
            lineHeight: token("mobile-detail-description-line"), numberOfLines: expanded() ? 0 : 2, textOverflow: "ellipsis" }}>{info()?.description}</Text>
        </Button>
      </If>
      <View class="mt-(--mobile-detail-actions-top) flex-row items-center gap-(--mobile-card-gap)">
        <Button disabled={d.busy() || (!d.tracks().length && !d.next())} accessibilityLabel="播放全部"
          onPress={() => void d.act(() => d.play(false, true))}
          class={`h-(--mobile-touch-target) flex-1 flex-row items-center justify-center gap-(--mobile-label-gap) rounded-full bg-primary active:opacity-60 disabled:opacity-40 ${focus}`}>
          <Icon name="play" class="size-(--mobile-detail-play-icon)" color="primary-foreground" />
          <Text class="font-medium text-primary-foreground" style={{ fontSize: token("mobile-track-title-size") }}>播放全部</Text>
        </Button>
        <If when={d.canFavorite()}>
          <Button accessibilityLabel={d.favoriteId() ? "取消收藏" : "收藏"} selected={!!d.favoriteId()} disabled={d.busy()}
            onPress={() => void d.act(() => d.setFavorite(!d.favoriteId()))}
            class={`size-(--mobile-touch-target) items-center justify-center rounded-full bg-muted active:opacity-60 disabled:opacity-40 ${focus}`}>
            <Icon name={d.favoriteId() ? "harmonyosHeartFill" : "harmonyosHeart"} color={d.favoriteId() ? "primary" : "foreground"} />
          </Button>
        </If>
      </View>
    </View>
    <If when={props.artist && (d.albums().length > 0 || !!d.albumNext())}>
      <View class="mt-(--mobile-detail-heading-top) mb-(--mobile-shelf-heading-gap) px-(--mobile-page-inset) flex-row justify-between items-center">
        <Text class="font-semibold text-foreground" style={{ fontSize: token("mobile-shelf-heading-size") }}>专辑</Text>
        <If when={!!d.albumNext()}><Button disabled={d.busy()} class={`h-(--mobile-touch-target) justify-center ${focus}`}
          onPress={() => void d.act(d.moreAlbums)}><Text class="text-primary" style={{ fontSize: token("mobile-shelf-caption-size") }}>加载更多专辑</Text></Button></If>
      </View>
      <CardShelf cards={d.albums()} kind="albums" open={props.open} />
    </If>
    <View class="px-(--mobile-page-inset) mt-(--mobile-detail-heading-top) mb-(--mobile-detail-heading-bottom) h-(--mobile-shelf-heading-height) flex-row items-center gap-(--mobile-label-gap)">
      <Text class="font-semibold text-foreground" style={{ fontSize: token("mobile-shelf-heading-size") }}>歌曲</Text>
      <Text class="text-muted-foreground" style={{ fontSize: token("mobile-shelf-caption-size") }}>{countText()}</Text>
    </View>
  </View>;
}
