import { pixelRatio, safeArea, Text, token, View, windowSize } from "nsh";
import { Button } from "nsh/base";
import { formatAudiobookTime, type AudiobookEntry } from "../../state/audiobooks";
import type { createSourceDetail } from "../../state/sourceDetail";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobileCard } from "../tabs";
import { CardShelf } from "./CardShelf";
import type { PlaylistDetailPalette } from "./detailPalette";
import { DetailHero, HeroAction } from "./DetailHero";
import { ListMessage } from "./kit";
import { TrackRowSkeleton } from "./TrackRow";

/** The detail placeholder mirrors the centered hero cover, metadata, actions and song rows. */
export function SourceDetailSkeleton() {
  const size = () => Math.min(204, Math.max(168, Math.round(windowSize().width * 0.48)));
  return <View accessibilityLabel="正在加载详情" class="px-(--mobile-page-inset)">
    <View class="items-center" style={{ paddingTop: safeArea().top + token("mobile-detail-bar-height") + 8 }}>
      <View class="rounded-2xl bg-muted" style={{ width: size(), height: size() }} />
      <View class="mt-5 w-3/5 h-6 rounded-lg bg-muted" />
      <View class="mt-2 w-2/5 h-3.5 rounded-full bg-muted" />
      <View class="mt-5 w-full flex-row gap-2.5">
        <View class="flex-1 h-(--mobile-touch-target) rounded-full bg-muted" />
        <View class="flex-1 h-(--mobile-touch-target) rounded-full bg-muted" />
      </View>
    </View>
    <View class="mt-5"><Each of={[0, 1, 2, 3, 4]}>{() => <TrackRowSkeleton />}</Each></View>
  </View>;
}

/** Cover, collection controls and artist albums scroll as the song list's header. */
export function SourceDetailHeader(props: {
  detail: ReturnType<typeof createSourceDetail>; title: string; cover?: string;
  source: { title: string; logo?: string }; save: () => void; artist: boolean;
  album?: boolean; audiobook?: AudiobookEntry; toggleAudiobook?: () => void; playPrimary?: () => void;
  palette: PlaylistDetailPalette; open: (item: MobileCard) => void;
}) {
  const d = props.detail, info = d.info;
  const count = () => d.total() ?? d.tracks().length;
  const countText = () => d.total() == null && d.next() ? `已加载 ${count()} 首` : `${count()} 首`;
  const tracksDisabled = () => d.busy() || (!d.tracks().length && !d.next());
  const metadata = () => [props.source.title, info()?.creator || info()?.subtitle, info()?.extra?.playCount != null ? `${info()!.extra!.playCount} 次播放` : null, info()?.year]
    .filter(Boolean).join(" · ");
  const hasResume = () => !!props.audiobook?.progress;
  const resumeLabel = () => {
    const prog = props.audiobook?.progress;
    if (!prog) return "";
    const duration = prog.duration ?? 0;
    const pos = formatAudiobookTime(prog.position);
    return duration > 0 ? `上次听到 · ${pos} / ${formatAudiobookTime(duration)}` : `上次听到 · ${pos}`;
  };
  const onPlayPrimary = () => {
    if (props.playPrimary) props.playPrimary();
    else void d.act(() => d.play(false, true));
  };
  return <View><DetailHero title={props.title} cover={props.cover} palette={props.palette} count={countText()}
    origin={metadata()} logo={props.source.logo} description={info()?.description} round={props.artist}>
      <HeroAction title={hasResume() ? "继续播放" : "播放全部"} icon="play" colors={props.palette.primary} disabled={tracksDisabled()} onPress={onPlayPrimary} />
      <HeroAction title={props.album ? "收藏专辑" : "存入歌单"} icon="plus" colors={props.palette.secondary} disabled={tracksDisabled()} onPress={props.save} />
      <If when={d.canFavorite()} else={
        <If when={!!props.album && !!props.toggleAudiobook}>
          <HeroAction iconOnly title={props.audiobook ? "移出有声书" : "存入有声书"}
            icon={props.audiobook ? "bookmarkCheck" : "bookmark"} selected={!!props.audiobook}
            colors={props.audiobook ? props.palette.primary : props.palette.secondary}
            disabled={d.busy()} onPress={() => props.toggleAudiobook!()} />
        </If>
      }><HeroAction iconOnly title={d.favoriteId() ? "取消收藏歌单" : "收藏歌单"}
        icon={d.favoriteId() ? "bookmarkCheck" : "bookmark"} selected={!!d.favoriteId()}
        colors={d.favoriteId() ? props.palette.primary : props.palette.secondary} disabled={d.busy()} onPress={() => void d.act(() => d.setFavorite(!d.favoriteId()))} /></If>
    </DetailHero>
    <If when={hasResume()}>
      <Button accessibilityLabel={`${resumeLabel()}，${props.audiobook!.progress!.track.title}`} disabled={d.busy()} onPress={onPlayPrimary}
        class={`mx-(--mobile-page-inset) mt-1 mb-2 rounded-2xl px-3.5 py-2.5 flex-row items-center gap-3 active:opacity-65 disabled:opacity-40 ${focus}`}
        style={{
          backgroundColor: props.palette.playingRow,
          borderWidth: 1 / pixelRatio(),
          borderColor: props.palette.divider,
        }}>
        <View class="size-8 shrink-0 rounded-[10px] items-center justify-center"
          style={{ backgroundColor: props.palette.primary.background }}>
          <Icon name="play" class="size-3.5" tint={props.palette.primary.foreground} />
        </View>
        <View class="flex-1 min-w-0 gap-0.5">
          <Text class="text-[11px] font-semibold" style={{ color: props.palette.accentInk, fontVariant: ["tabular-nums"], numberOfLines: 1 }}>
            {resumeLabel()}
          </Text>
          <Text class="text-[13px] font-medium" style={{ color: props.palette.foreground, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {props.audiobook!.progress!.track.title}
          </Text>
        </View>
        <Icon name="right" class="size-3.5 opacity-55" tint={props.palette.muted} />
      </Button>
    </If>
    <If when={props.artist && (d.albums().length > 0 || !!d.albumNext())}>
      <View class="mt-(--mobile-detail-heading-top) mb-(--mobile-shelf-heading-gap) px-(--mobile-page-inset) flex-row justify-between items-center">
        <Text class="font-semibold" style={{ color: props.palette.foreground, fontSize: token("mobile-shelf-heading-size") }}>专辑</Text>
        <If when={!!d.albumNext()}><Button disabled={d.busy()} class={`h-(--mobile-touch-target) justify-center ${focus}`}
          onPress={() => void d.act(d.moreAlbums)}><Text style={{ color: props.palette.accentInk, fontSize: token("mobile-shelf-caption-size") }}>加载更多专辑</Text></Button></If>
      </View>
      <CardShelf cards={d.albums()} kind="albums" open={props.open} />
    </If>
    <If when={!d.tracks().length && !d.next()}><ListMessage title="暂无曲目" /></If>
  </View>;
}
