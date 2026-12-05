import { colorScheme, computed, createAnimatedValue, List, safeArea, Text, token, View } from "nsh";
import { Button, createPullRefresh, RefreshIndicator, refreshIndicator } from "../ui/kit";
import type { Core } from "haiku/native";
import { sourceIdentity, type PluginSnapshot } from "../../state/plugins";
import { createSourceDetail } from "../../state/sourceDetail";
import { trackKey, usePlayingKey } from "../../state/playback";
import { playlistAccent } from "../../ui/theme";
import type { MobileCard } from "../tabs";
import { playlistDetailPalette } from "../ui/detailPalette";
import { DetailStickyBar } from "../ui/DetailHero";
import { SourceDetailHeader, SourceDetailSkeleton } from "../ui/SourceDetailHeader";
import { DetailSong, TrackMenus, trackActions } from "../ui/TrackActions";

function Retry(props: { message: string; retry: () => void }) {
  return <View class="px-(--mobile-page-inset) flex-row items-center gap-(--mobile-label-gap)">
    <Text role="alert" class="flex-1 text-destructive" style={{ fontSize: token("mobile-body-size") }}>{props.message}</Text>
    <Button title="重试" onPress={props.retry} />
  </View>;
}

/** A single virtual list owns refresh, pagination and the native scroll-linked glass header. */
export function SourceDetailPage(props: {
  core: Core; snapshot: PluginSnapshot; reference: string; title: string; cover?: string; active: boolean; bottomInset: number;
  queue: () => void; back: () => void; open: (item: MobileCard) => void;
}) {
  const actions = trackActions(props.core), d = createSourceDetail(props), playing = usePlayingKey(props.core);
  const source = computed(() => sourceIdentity(props.snapshot, d.identity().source));
  const title = () => d.info()?.title || props.title, cover = () => d.info()?.cover || props.cover;
  const readAccent = playlistAccent(props.core, cover, () => d.identity().source, "all");
  const accent = computed(readAccent);
  const palette = computed(() => playlistDetailPalette(accent()?.primary, colorScheme() === "dark"));
  const showTrackCover = () => d.isPlaylist() || d.identity().kind === "artist";
  const scroll = createAnimatedValue(0);
  const loaded = () => !!d.info() || d.first.state() === "ready" || d.tracks().length > 0;
  const firstError = () => d.error() || (d.first.error() ? String(d.first.error()) : "");
  const retry = () => { if (!d.busy() && !d.first.loading()) d.first.refetch(); };
  const refresh = createPullRefresh(() => props.active && !d.busy() ? props.reference : undefined, d.first.loading, d.first.refetch);
  return <View class="flex-1" style={{ backgroundColor: palette().background }}>
    <List class="flex-1" scrollValue={scroll} each={d.tracks()} estimatedItemSize={56}
      contentStyle={{ paddingBottom: props.bottomInset }}
      refreshIndicator={refreshIndicator} pullValue={refresh.pull} refreshing={refresh.refreshing()} onRefresh={refresh.onRefresh()}
      onLoadMore={d.requestMore}
      header={<View>
        <If when={!loaded() && !firstError()}><SourceDetailSkeleton /></If>
        <If when={loaded()}><SourceDetailHeader source={source()} detail={d} title={title()} cover={cover()} palette={palette()}
          save={() => void d.act(async () => actions.saving.set(await d.allTracks()))} artist={d.identity().kind === "artist"} open={props.open} /></If>
        <If when={!!firstError()}>
          <View style={{ paddingTop: loaded() ? 0 : safeArea().top + token("mobile-detail-cover-top") }}>
            <Retry message={firstError()} retry={retry} />
          </View>
        </If>
      </View>}
      footer={<If when={!!d.moreError()}><Retry message={d.moreError()} retry={() => void d.loadMoreTracks()} /></If>}>
      {(track, index) => {
        const key = computed(() => trackKey(track()));
        return <DetailSong palette={palette()} showCover={showTrackCover()} track={track()} index={index()} playing={playing() === key()} actions={actions} play={() => void d.act(() => props.core.player.play(d.tracks(), index()))} />;
      }}
    </List>
    <RefreshIndicator top={safeArea().top + token("mobile-detail-bar-height")} pull={refresh.pull} scroll={scroll} refreshing={refresh.refreshing()} />
    <DetailStickyBar title={title()} scroll={scroll} palette={palette()} back={props.back} />
    <TrackMenus palette={palette()} actions={actions} queue={props.queue} />
  </View>;
}
