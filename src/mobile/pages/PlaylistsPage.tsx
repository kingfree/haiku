import { computed, createAnimatedValue, effect, Image, List, signal, Text, token, View, type InputRef, type ListRef } from "nsh";
import { Button as Pressable } from "nsh/base";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "../../state/plugins";
import { createPluginPlaylists, filterPlaylists, playlistCounts, type PlaylistScope, type PluginPlaylistItem } from "../../state/pluginPlaylists";
import { playHomeEntry } from "../../state/home";
import { errorMessage, toast } from "../../state/toasts";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobileRoute } from "../tabs";
import { Button, createPullRefresh, RefreshIndicator, refreshIndicator } from "../ui/kit";
import { SearchField, SearchTopBar, searchBarHeight } from "../ui/SearchTopBar";
import { SourcePicker } from "../ui/SourcePicker";
import { PlaylistBandRow, PlaylistBandSkeleton } from "../ui/PlaylistBandRow";

const scopes = [{ id: "all", label: "全部" }, { id: "owned", label: "自建" }, { id: "saved", label: "收藏" }] as const;
const message = "items-center mx-(--mobile-page-inset) mt-(--mobile-result-message-top) gap-2";
const oneLine = { numberOfLines: 1, textOverflow: "ellipsis" } as const;

/** The selected source is fetched once. The keyword and ownership scope only filter its local list. */
export function PlaylistsPage(props: {
  core: Core; snapshot: PluginSnapshot; active: boolean; bottomInset: number; open: (route: MobileRoute) => void;
}) {
  const playlists = createPluginPlaylists(props), source = playlists.source;
  const keyword = signal(""), scope = signal<PlaylistScope>("all"), playing = signal(false);
  const counts = computed(() => playlistCounts(playlists.items()));
  const visible = computed(() => filterPlaylists(playlists.items(), keyword(), scope()));
  const filtered = () => !!keyword().trim() || scope() !== "all";
  const refreshKey = () => props.active && source()?.hasRemote && !playlists.authRequired() ? source()?.id : undefined;
  const refresh = createPullRefresh(refreshKey, () => playlists.loading() || playlists.refreshing(), playlists.refresh);
  const scroll = createAnimatedValue(0);
  let list: ListRef | undefined, input: InputRef | undefined;
  const toTop = () => list?.scrollToOffset({ offset: 0, animated: false });
  effect(() => { playlists.sourceId(); scope.set("all"); toTop(); });
  effect(() => { if (!counts().hasOwnershipSplit) scope.set("all"); });
  effect(() => { if (!props.active) input?.blur(); });

  async function play(item: PluginPlaylistItem) {
    if (playing()) return;
    playing.set(true);
    try {
      await playHomeEntry(props.core, { title: item.title, cover: item.cover, to: { reference: { source: item.sourceId, kind: "playlist", id: item.id } } });
    } catch (e) { toast.show({ title: "播放失败", description: errorMessage(e), tone: "error" }); }
    finally { playing.set(false); }
  }

  return <View class="flex-1 bg-background">
    <List class="flex-1" ref={node => { list = node; }} scrollValue={scroll} keyboardDismissMode="on-drag"
      each={visible()} keyExtractor={item => item.key} estimatedItemSize={token("mobile-playlist-row-height") + token("mobile-playlist-row-gap")}
      contentStyle={{ paddingBottom: props.bottomInset }} refreshIndicator={refreshKey() ? refreshIndicator : undefined}
      refreshing={refresh.refreshing()} pullValue={refresh.pull} onRefresh={refresh.onRefresh()}
      header={<View>
        <View class="shrink-0" style={{ height: searchBarHeight() }} />
        <If when={!!source()} else={<View class={message}>
          <View class="opacity-50"><Icon name="playlist" class="size-7" color="muted-foreground" /></View>
          <Text class="text-sm text-muted-foreground">还没有支持歌单的来源</Text>
          <Text class="text-xs text-muted-foreground opacity-60">前往「我的」添加或启用插件</Text>
        </View>}>
          <View class="pt-1 pb-3 px-(--mobile-page-inset)">
            <View class="flex-row items-baseline gap-2">
              <Text role="header" class="flex-1 min-w-0 text-lg font-semibold text-foreground" style={oneLine}>{source()!.title}</Text>
              <If when={counts().total > 0 || (!playlists.loading() && !playlists.authRequired() && !playlists.error())}>
                <Text class="shrink-0 font-mono text-muted-foreground" style={{ fontSize: token("mobile-feed-artist-size"), fontVariant: ["tabular-nums"] }}>
                  {filtered() ? `${visible().length} / ${counts().total} 张` : `${counts().total} 张`}
                </Text>
              </If>
            </View>
            <If when={counts().hasOwnershipSplit}><View role="tablist" class="mt-2 flex-row gap-5">
              <Each of={scopes}>{option => <Pressable role="tab" selected={scope() === option().id} accessibilityLabel={option().label}
                class={`h-(--mobile-shortcut-height) items-center justify-center active:opacity-60 ${focus}`} hitSlop={7}
                onPress={() => { scope.set(option().id); toTop(); }}>
                <Text class={scope() === option().id ? "font-semibold text-foreground" : "text-muted-foreground"} style={{ fontSize: token("mobile-body-size") }}>{option().label}</Text>
                <If when={scope() === option().id}><View class="absolute bottom-0 w-(--mobile-search-indicator-width) h-[2.5px] rounded-full bg-primary" /></If>
              </Pressable>}</Each>
            </View></If>
          </View>
          <If when={playlists.authRequired()}><View class="mx-(--mobile-page-inset) mb-3 items-center gap-3 p-5 rounded-(--mobile-group-radius) bg-mobile-group-surface">
            <If when={!!source()!.logo} else={<Icon name="plug" class="size-10" color="muted-foreground" />}><Image src={source()!.logo!} class="size-10 rounded-lg" style={{ objectFit: "cover" }} /></If>
            <Text class="text-sm text-foreground">{`登录后查看「${source()!.title}」的歌单`}</Text>
            <Button title="去登录" variant="primary" onPress={() => props.open({ kind: "setting", page: "plugin", title: source()!.title, id: source()!.pluginId })} />
          </View></If>
          <If when={playlists.loading() && !counts().total}><PlaylistBandSkeleton /></If>
          <If when={!counts().total && !playlists.loading() && !playlists.authRequired() && !playlists.error()}>
            <View class={message}><Text class="text-sm text-muted-foreground">{`「${source()!.title}」还没有歌单`}</Text></View>
          </If>
          <If when={!!counts().total && !visible().length}><View class={message}>
            <Text class="text-sm text-muted-foreground">{`没有匹配“${keyword().trim()}”的歌单`}</Text>
            <Button title="清除筛选" onPress={() => { keyword.set(""); scope.set("all"); toTop(); }} />
          </View></If>
        </If>
      </View>}
      footer={<If when={!!playlists.error()}><View class="items-center px-(--mobile-page-inset) py-4">
        <Text role="alert" class="text-center text-destructive">{playlists.error()}</Text><Button title="重试" onPress={playlists.refresh} />
      </View></If>}>
      {(item, index) => <PlaylistBandRow core={props.core} item={item()} index={index()} keyword={keyword().trim()} busy={playing()}
        open={() => props.open({ kind: "source", reference: item().reference, title: item().title, cover: item().cover })} play={() => void play(item())} />}
    </List>
    <If when={!!refreshKey()}><RefreshIndicator top={searchBarHeight()} pull={refresh.pull} refreshing={refresh.refreshing()} /></If>
    <SearchTopBar scroll={scroll}>
      <SearchField placeholder="筛选歌单" value={keyword()} inputRef={node => { input = node; }} onChange={value => { keyword.set(value); toTop(); }} onSubmit={() => input?.blur()} />
      <If when={!!source()}><SourcePicker sources={playlists.sources()} current={source()!} onSelect={playlists.selectSource} /></If>
    </SearchTopBar>
  </View>;
}
