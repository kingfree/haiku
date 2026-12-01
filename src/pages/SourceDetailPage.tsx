import { Scroll, signal, Text, View } from "nsh";
import type { Core } from "haiku/native";
import type { Route } from "../shell/navigation";
import { createSourceDetail } from "../state/sourceDetail";
import { Button } from "../ui/Button";
import { ErrorState, Spinner } from "../ui/Discovery";
import { SourceGrid, SourceTracks } from "./SourceContent";
import { ActionMenu, Dialog, type ActionMenuItem } from "../ui/Surfaces";
import { AutoDownloadControls } from "../ui/AutoDownloadControls";
import { DetailAction, DetailHeader, DetailLoadingSkeleton } from "../ui/DetailHeader";
import { DetailSky } from "../ui/DetailSky";
import { playlistAccent } from "../ui/theme";
import { usePageRefresh } from "../shell/pageRefresh";
import { navigationOffset, navigationScroll, NavigationScrollArea, NavigationScrollHeader } from "../ui/Chrome";

/** One retained page per EntityRef. Resources reject stale loads; pagination also checks its epoch. */
export function SourceDetailPage(props: { core: Core; reference: string; active: boolean; navigate: (route: Route) => void }) {
  const { info, tracks, albums, first, isPlaylist, next, albumNext, canFavorite, favoriteId, setFavorite,
    busy, error, act, play, moreBusy, moreError, loadMoreTracks, moreAlbums, requestMore } = createSourceDetail(props);
  const expanded = signal(false), unfavorite = signal(false);
  const scrolled = navigationScroll(() => props.active), offset = navigationOffset(() => props.active);
  const accent = playlistAccent(props.core, () => isPlaylist() ? info()?.cover : undefined, () => info()?.reference?.source);
  usePageRefresh(() => props.active, {
    run: () => first.refetch(),
    disabled: () => first.loading() || busy() || unfavorite(),
  });
  return <View testID="page-source-detail" class="flex-1 min-h-0"
    style={{ display: props.active ? "flex" : "none", flexDirection: "column" }}>
    <NavigationScrollArea>
      <If when={!info()}>
        <Scroll class="flex-1" onScroll={(e) => scrolled(e.offset.y > 0)}
          contentClass="pl-(--content-inset-left) pr-(--content-inset-right) pb-(--dock-scroll-clearance)">
          <NavigationScrollHeader class="gap-3">
            <If when={!first.error() && !error()}>
              <DetailLoadingSkeleton playlist={isPlaylist()} />
            </If>
            <If when={!!first.error() || !!error()}>
              <View class="gap-2 py-4">
                <Text class="text-sm text-destructive">{error() || String(first.error())}</Text>
                <View class="flex-row">
                  <Button label="重试详情" size="sm" onPress={() => { error.set(""); first.refetch(); }} />
                </View>
              </View>
            </If>
          </NavigationScrollHeader>
        </Scroll>
      </If>
      <If when={!!info()}>
        <SourceTracks core={props.core} tracks={tracks()} active={props.active && !unfavorite() && !expanded()} detail accent={accent()?.primary} onScrolled={scrolled} onScrollOffset={offset}
          onLoadMore={requestMore}
          header={<NavigationScrollHeader class="gap-2">
            <If when={isPlaylist()}>
              <DetailSky core={props.core} active={props.active} cover={info()!.cover} source={info()!.reference?.source} />
            </If>
            <If when={!!first.error() || !!error()}>
              <Text class="text-sm text-destructive">{error() || String(first.error())}</Text>
              <Button label="重试详情" size="sm" onPress={() => { error.set(""); first.refetch(); }} />
            </If>
            <DetailHeader playlist={isPlaylist()} title={info()!.title} cover={info()!.cover} description={info()!.description}
              metadata={[info()!.creator || info()!.subtitle || (info()!.artists ?? []).map((a:any)=>typeof a==="string"?a:a.name).join(" / "),
                info()!.track_count != null ? `${info()!.track_count} 首` : null, info()!.year].filter(Boolean).join(" · ")}>
              <DetailAction label="播放全部" icon="play" primary accent={accent()} pill={isPlaylist()} disabled={!tracks().length || busy()} onPress={() => void act(() => play(false))} />
              <If when={info()!.reference?.kind !== "artist"}>
                <DetailAction label="下载全部" icon="download" pill={isPlaylist()} disabled={busy()} onPress={() => void act(() => props.core.downloads.enqueue(info()!.reference))} />
              </If>
              <ActionMenu
                label="…"
                accessibilityLabel="更多歌单操作"
                items={[
                  { label: "随机播放", disabled: !tracks().length || busy(), onSelect: () => void act(() => play(true)) },
                  ...(canFavorite() ? [{
                    label: favoriteId() ? "取消收藏歌单" : "收藏歌单",
                    disabled: busy(),
                    onSelect: () => favoriteId() ? unfavorite.set(true)
                      : void act(() => setFavorite(true)),
                  }] : []),
                  ...(info()!.description ? [{ label: "查看完整简介…", onSelect: () => expanded.set(true) }] : []),
                ] satisfies ActionMenuItem[]}
              />
            </DetailHeader>
            <If when={!!favoriteId()}><View class="py-2"><AutoDownloadControls core={props.core} id={favoriteId()!} /></View></If>
            <If when={info()!.reference?.kind === "artist"}>
              <Text class="text-sm font-semibold text-foreground">专辑</Text>
              <SourceGrid items={albums()} navigate={props.navigate} compact />
              <If when={!!albumNext()}><Button label="加载更多专辑" size="sm" loading={busy()} onPress={() => void act(moreAlbums)} /></If>
              <Text class="text-sm font-semibold text-foreground">热门曲目</Text>
            </If>
          </NavigationScrollHeader>}
          footer={<If when={moreBusy() || !!moreError() || !!next()}>
            <View class="py-3 items-center justify-center gap-2">
              <If when={moreBusy()}><Spinner label="正在加载更多曲目…" /></If>
              <If when={!!moreError()}><ErrorState message={moreError()} retry={() => void loadMoreTracks()} /></If>
              <If when={!!next() && !moreBusy() && !moreError()}>
                <Button label="加载更多曲目" size="sm" variant="ghost" onPress={() => void loadMoreTracks()} />
              </If>
            </View>
          </If>} />
      </If>
    </NavigationScrollArea>
    <Dialog open={expanded()} onOpenChange={e=>{if(!e.open)expanded.set(false);}} class="w-112 p-5 gap-4">
      <Text role="header" class="text-lg font-semibold text-foreground">歌单简介</Text>
      <Text class="text-sm text-muted-foreground">{info()?.description}</Text>
      <Button label="关闭简介" onPress={()=>expanded.set(false)} />
    </Dialog>
    <Dialog open={unfavorite()} onOpenChange={event => { if (!event.open) unfavorite.set(false); }}
      class="w-112 p-5 gap-4">
      <Text role="header" class="text-lg font-semibold text-foreground">取消收藏歌单？</Text>
      <Text class="text-sm text-muted-foreground">仅移除此设备的收藏与离线快照，远端歌单保持不变。</Text>
      <View class="flex-row justify-end gap-2">
        <Button label="取消" onPress={() => unfavorite.set(false)} />
        <Button label="确认取消收藏" variant="destructive" onPress={() => void act(async () => {
          await setFavorite(false);
          unfavorite.set(false);
        })} />
      </View>
    </Dialog>
  </View>;
}
