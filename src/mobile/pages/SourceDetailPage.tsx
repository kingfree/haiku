import { colorScheme, computed, createAnimatedValue, List, safeArea, Text, token, View } from "nsh";
import { Button as Pressable } from "nsh/base";
import { Button, createPullRefresh, RefreshIndicator, refreshIndicator } from "../ui/kit";
import type { Core } from "haiku/native";
import { sourceIdentity, type PluginSnapshot } from "../../state/plugins";
import { createSourceDetail } from "../../state/sourceDetail";
import { trackKey, usePlayingKey } from "../../state/playback";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { playlistAccent } from "../../ui/theme";
import type { MobileCard } from "../tabs";
import { glassSurface, topBarMaterial } from "../ui/glassSurface";
import { playlistDetailPalette } from "../ui/detailPalette";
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
  const palette = computed(() => d.isPlaylist() ? playlistDetailPalette(accent()?.primary, colorScheme() === "dark") : undefined);
  const scroll = createAnimatedValue(0);
  const glass = computed(() => scroll.interpolate({
    inputRange: [0, token("mobile-detail-bar-height")], outputRange: [0, 1], extrapolate: "clamp",
  }));
  const glassOpacity = computed(() => glass().mul(-1).add(1));
  const backScale = computed(() => glass().mul(token("mobile-detail-back-collapsed-size") / token("mobile-detail-back-size") - 1).add(1));
  const loaded = () => !!d.info() || d.first.state() === "ready" || d.tracks().length > 0;
  const firstError = () => d.error() || (d.first.error() ? String(d.first.error()) : "");
  const retry = () => { if (!d.busy() && !d.first.loading()) d.first.refetch(); };
  const refresh = createPullRefresh(() => props.active && !d.busy() ? props.reference : undefined, d.first.loading, d.first.refetch);
  return <View class="flex-1 bg-background" style={{ backgroundColor: palette()?.background }}>
    <List class="flex-1" scrollValue={scroll} each={d.tracks()} estimatedItemSize={token(d.isPlaylist() ? "mobile-playlist-track-height" : "mobile-track-height")}
      contentStyle={{ paddingBottom: props.bottomInset }}
      refreshIndicator={refreshIndicator} pullValue={refresh.pull} refreshing={refresh.refreshing()} onRefresh={refresh.onRefresh()}
      onLoadMore={d.requestMore}
      header={<View>
        <If when={!loaded() && !firstError()}><SourceDetailSkeleton /></If>
        <If when={loaded()}><SourceDetailHeader source={source()} detail={d} title={title()} cover={cover()} palette={palette()} tint={accent()?.soft ?? token("mobile-group-surface")}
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
        return <DetailSong palette={palette()} track={track()} index={index()} playing={playing() === key()} actions={actions} play={() => void d.act(() => props.core.player.play(d.tracks(), index()))} />;
      }}
    </List>
    <RefreshIndicator top={safeArea().top + token("mobile-detail-bar-height")} pull={refresh.pull} refreshing={refresh.refreshing()} />
    <View class="absolute inset-x-0 top-0 justify-end" style={{ pointerEvents: "box-none",
      height: safeArea().top + token("mobile-detail-bar-height") }}>
      <View class="absolute inset-0 justify-end pointer-events-none" style={{ opacity: glass() }}>
        <View class="absolute inset-0" style={topBarMaterial("detail")} />
        <View class="h-(--mobile-detail-bar-height) px-(--mobile-detail-bar-title-inset) items-center justify-center">
          <Text class="w-full text-center font-semibold text-foreground"
            style={{ fontSize: token("mobile-detail-bar-title-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>{title()}</Text>
        </View>
      </View>
      <View class="h-(--mobile-detail-bar-height) pl-(--mobile-detail-back-inset) items-start justify-center" style={{ pointerEvents: "box-none" }}>
        <Pressable accessibilityLabel="返回" onPress={props.back} hitSlop={(token("mobile-touch-target") - token("mobile-detail-back-size")) / 2}
          class={`size-(--mobile-detail-back-size) rounded-full items-center justify-center active:opacity-60 ${focus}`}>
          <View class="absolute inset-0 pointer-events-none" style={{ transform: [{ scale: backScale() }] }}>
            <View class="absolute inset-0" style={{ opacity: glassOpacity() }}>
              <View class="absolute inset-0 rounded-full" style={glassSurface()} />
            </View>
            <View class="absolute inset-0 rounded-full bg-mobile-detail-back-surface" style={{ opacity: glass() }} />
          </View>
          <Icon name="left" class="size-5" color="foreground" />
        </Pressable>
      </View>
    </View>
    <TrackMenus palette={palette()} actions={actions} queue={props.queue} />
  </View>;
}
