import { homeContentInset, type HomeScroll, homeScrollThrottle } from "../ui/homeScroll";
import { computed, effect, List, signal, Text, token, View, type ListRef } from "nsh";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "../../state/plugins";
import { createPluginPlaylists, filterPlaylists, playlistCounts, type PlaylistScope, type PluginPlaylistItem } from "../../state/pluginPlaylists";
import { playHomeEntry } from "../../state/home";
import { errorMessage, toast } from "../../state/toasts";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobileRoute } from "../tabs";
import { GlassPopover } from "../ui/GlassPopover";
import { Button, Choice, createPullRefresh, ListMessage, RefreshIndicator, refreshIndicator } from "../ui/kit";
import { PlaylistSleeve } from "../ui/PlaylistSleeve";
import { TrackRowSkeleton } from "../ui/TrackRow";

const scopeTitles: Record<PlaylistScope, string> = { all: "全部", owned: "自建", saved: "收藏" };

/** Browse the active home source, including its offline playlist mirrors. */
export function PlaylistsPage(p: {
  scroll: HomeScroll; core: Core; snapshot: PluginSnapshot; sourceId: string; active: boolean; bottomInset: number; open: (route: MobileRoute) => void;
}) {
  const data = createPluginPlaylists(p), scope = signal<PlaylistScope>("all"), filterOpen = signal(false), busy = signal(false);
  const counts = computed(() => playlistCounts(data.items()));
  const items = computed(() => filterPlaylists(data.items(), "", scope()));
  const filterOptions = computed(() => [
    { value: "all" as PlaylistScope, title: "全部歌单", count: counts().total },
    { value: "owned" as PlaylistScope, title: "自建歌单", count: counts().ownedCount },
    { value: "saved" as PlaylistScope, title: "收藏歌单", count: counts().savedCount },
  ]);
  const summary = () => scope() === "all" ? `共 ${items().length} 个歌单` : `${scopeTitles[scope()]} · ${items().length} 个歌单`;
  const refreshKey = () => p.active && data.source()?.hasRemote && !data.authRequired() ? p.sourceId : undefined;
  const refresh = createPullRefresh(refreshKey, () => data.loading() || data.refreshing(), data.refresh);
  let list: ListRef | undefined;
  effect(() => { p.sourceId; scope.set("all"); filterOpen.set(false); });
  effect(() => { if (!counts().hasOwnershipSplit && scope() !== "all") scope.set("all"); });
  effect(() => { scope(); p.sourceId; list?.scrollToOffset({ offset: 0, animated: false }); });
  async function play(item: PluginPlaylistItem) {
    if (busy()) return;
    busy.set(true);
    try {
      if (item.localOnlyId) await p.core.player.play(p.core.collections.tracks(item.localOnlyId) as unknown[], 0);
      else await playHomeEntry(p.core, { title: item.title, to: { reference: { source: item.sourceId, kind: "playlist", id: item.id } } });
    } catch (e) { toast.show({ title: "播放失败", description: errorMessage(e), tone: "error" }); }
    finally { busy.set(false); }
  }
  return <View class="flex-1"><List scrollValue={p.scroll.y} onScroll={p.scroll.onScroll} scrollEventThrottle={homeScrollThrottle} class="flex-1" ref={r => { list = r; p.scroll.bindList(r); }} each={items()} keyExtractor={i => i.key}
    estimatedItemSize={token("mobile-playlist-row-height")} contentStyle={{ paddingBottom: p.bottomInset }}
    refreshIndicator={refreshKey() ? refreshIndicator : undefined} refreshing={refresh.refreshing()} pullValue={refresh.pull} onRefresh={refresh.onRefresh()}
    header={<View style={{ paddingTop: homeContentInset() }}>
      <If when={!data.loading() && !data.authRequired() && !data.error() && data.items().length > 0}>
        <View class="mx-(--mobile-page-inset) mt-1.5 mb-0.5 h-(--mobile-playlist-bar-height) flex-row items-center justify-between">
          <Text class="text-xs text-muted-foreground">{summary()}</Text>
          <If when={counts().hasOwnershipSplit}>
            <GlassPopover open={filterOpen()} onOpenChange={filterOpen.set} offset={4}
              trigger={<View role="button" focusable accessibilityLabel={`筛选歌单，当前${scopeTitles[scope()]}`}
                class={`h-(--mobile-touch-target) -mr-2 px-2 flex-row items-center gap-1 active:opacity-60 ${focus}`}>
                <Text class={`text-xs ${scope() === "all" ? "font-medium text-muted-foreground" : "font-semibold text-primary"}`}>{scopeTitles[scope()]}</Text>
                <View style={{ rotate: filterOpen() ? "180deg" : "0deg" }}>
                  <Icon name="down" class="size-3.5" color={scope() === "all" ? "muted-foreground" : "primary"} />
                </View>
              </View>}>
              <View role="menu" class="gap-0.5" style={{ width: token("mobile-filter-menu-width") }}>
                <Each of={filterOptions()}>{option =>
                  <Choice menu title={option().title} count={option().count} selected={option().value === scope()}
                    onPress={() => { filterOpen.set(false); scope.set(option().value); }} />}
                </Each>
              </View>
            </GlassPopover>
          </If>
        </View>
      </If>
      <If when={data.authRequired()}><Button title="登录来源" onPress={() => p.open({ kind: "setting", page: "plugin", title: data.source()!.title, id: data.source()!.pluginId })} /></If>
      <If when={data.loading()}><View class="px-(--mobile-page-inset)"><Each of={[0,1,2]}>{() => <TrackRowSkeleton />}</Each></View></If>
      <If when={!data.loading() && !data.error() && !items().length && !data.authRequired()}><ListMessage title={data.source() ? "此分组还没有歌单" : "当前来源不提供歌单"} /></If>
      <If when={!!data.error()}><ListMessage title={data.error()!} retry={data.refresh} /></If>
    </View>}>
    {item => <PlaylistSleeve item={item()} busy={busy()} play={() => void play(item())} open={() => p.open({ kind: "source", reference: item().reference, title: item().title, cover: item().cover })} />}
  </List>
  <If when={!!refreshKey()}><RefreshIndicator top={homeContentInset()} pull={refresh.pull} scroll={p.scroll.y} refreshing={refresh.refreshing()} /></If>
  </View>;
}
