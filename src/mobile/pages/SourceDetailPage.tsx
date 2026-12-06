import { colorScheme, computed, createAnimatedValue, List, safeArea, signal, Text, token, View } from "nsh";
import { Button, createPullRefresh, RefreshIndicator, refreshIndicator } from "../ui/kit";
import type { Core } from "haiku/native";
import { mirrorAudiobooks, playAudiobookTracks, resumeAudiobook } from "../../state/audiobooks";
import { sourceIdentity, type PluginSnapshot } from "../../state/plugins";
import { createSourceDetail } from "../../state/sourceDetail";
import { trackKey, usePlayingKey } from "../../state/playback";
import { toast } from "../../state/toasts";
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
  const audiobooks = mirrorAudiobooks(props.core);
  const albumCollectOpen = signal(false);
  const source = computed(() => sourceIdentity(props.snapshot, d.identity().source));
  const title = () => d.info()?.title || props.title, cover = () => d.info()?.cover || props.cover;
  const isAlbum = () => d.identity().kind === "album" || d.identity().kind === "program";
  const audiobook = computed(() => isAlbum() ? audiobooks.byReference(props.reference) : undefined);
  const readAccent = playlistAccent(props.core, cover, () => d.identity().source, "all");
  const accent = computed(readAccent);
  const palette = computed(() => playlistDetailPalette(accent()?.primary, colorScheme() === "dark"));
  const showTrackCover = () => d.isPlaylist() || d.identity().kind === "artist";
  const scroll = createAnimatedValue(0);
  const loaded = () => !!d.info() || d.first.state() === "ready" || d.tracks().length > 0;
  const firstError = () => d.error() || (d.first.error() ? String(d.first.error()) : "");
  const retry = () => { if (!d.busy() && !d.first.loading()) d.first.refetch(); };
  const refresh = createPullRefresh(() => props.active && !d.busy() ? props.reference : undefined, d.first.loading, d.first.refetch);

  function toggleAudiobook() {
    if (audiobook()) {
      props.core.audiobooks.remove(props.reference);
      toast.show({ title: "已移出有声书", tone: "success" });
      return;
    }
    const id = d.identity();
    const count = d.total() ?? (d.tracks().length || undefined);
    props.core.audiobooks.add({
      reference: props.reference,
      sourceId: id.source,
      kind: id.kind,
      id: id.id,
      title: title(),
      subtitle: d.info()?.creator || d.info()?.subtitle,
      cover: cover(),
      trackCount: count ?? undefined,
      addedAt: Date.now(),
    });
    toast.show({ title: "已存入有声书", tone: "success" });
  }

  function playPrimary() {
    const book = audiobook();
    if (!book) {
      void d.act(() => d.play(false, true));
      return;
    }
    void d.act(async () => {
      const prog = book.progress;
      if (prog?.track) {
        const key = trackKey(prog.track);
        const found = d.tracks().findIndex(t => trackKey(t) === key);
        if (found >= 0) {
          await playAudiobookTracks(props.core, props.reference, d.tracks(), found, prog.position, 0);
          return;
        }
        await resumeAudiobook(props.core, book);
        return;
      }
      if (d.tracks().length) {
        await playAudiobookTracks(props.core, props.reference, d.tracks(), 0, 0, 0);
        return;
      }
      await resumeAudiobook(props.core, book);
    });
  }

  function playRow(index: number) {
    if (audiobook()) {
      void d.act(() => playAudiobookTracks(props.core, props.reference, d.tracks(), index, 0, 0));
    } else {
      void d.act(() => props.core.player.play(d.tracks(), index));
    }
  }

  const albumCountText = () => {
    const count = d.total() ?? d.tracks().length;
    return count > 0 ? `${count} 首` : undefined;
  };

  return <View class="flex-1" style={{ backgroundColor: palette().background }}>
    <List class="flex-1" scrollValue={scroll} each={d.tracks()} estimatedItemSize={56}
      contentStyle={{ paddingBottom: props.bottomInset }}
      refreshIndicator={refreshIndicator} pullValue={refresh.pull} refreshing={refresh.refreshing()} onRefresh={refresh.onRefresh()}
      onLoadMore={d.requestMore}
      header={<View>
        <If when={!loaded() && !firstError()}><SourceDetailSkeleton /></If>
        <If when={loaded()}><SourceDetailHeader source={source()} detail={d} title={title()} cover={cover()} palette={palette()}
          album={isAlbum()} audiobook={audiobook()} toggleAudiobook={toggleAudiobook} playPrimary={playPrimary}
          save={() => {
            if (isAlbum()) albumCollectOpen.set(true);
            else void d.act(async () => actions.saving.set(await d.allTracks()));
          }}
          artist={d.identity().kind === "artist"} open={props.open} /></If>
        <If when={!!firstError()}>
          <View style={{ paddingTop: loaded() ? 0 : safeArea().top + token("mobile-detail-cover-top") }}>
            <Retry message={firstError()} retry={retry} />
          </View>
        </If>
      </View>}
      footer={<If when={!!d.moreError()}><Retry message={d.moreError()} retry={() => void d.loadMoreTracks()} /></If>}>
      {(track, index) => {
        const key = computed(() => trackKey(track()));
        return <DetailSong palette={palette()} showCover={showTrackCover()} track={track()} index={index()} playing={playing() === key()} actions={actions} play={() => playRow(index())} />;
      }}
    </List>
    <RefreshIndicator top={safeArea().top + token("mobile-detail-bar-height")} pull={refresh.pull} scroll={scroll} refreshing={refresh.refreshing()} />
    <DetailStickyBar title={title()} scroll={scroll} palette={palette()} back={props.back} />
    <TrackMenus palette={palette()} actions={actions} queue={props.queue}
      albumCollect={isAlbum() ? {
        open: albumCollectOpen,
        get title() { return title(); },
        get cover() { return cover(); },
        get subtitle() { return [source().title, albumCountText()].filter(Boolean).join(" · "); },
        isAudiobook: () => !!audiobook(),
        toggleAudiobook,
        resolveTracks: () => d.allTracks(),
      } : undefined} />
  </View>;
}
