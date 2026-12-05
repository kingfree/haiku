import { computed, createAnimatedValue, effect, List, signal, Text, token, View, type InputRef, type ListRef } from "nsh";
import { Button as Pressable } from "nsh/base";
import { Button, createPullRefresh, RefreshIndicator, refreshIndicator } from "../ui/kit";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "../../state/plugins";
import { createSearch, stripHighlight } from "../../state/search";
import { playInserted, trackKey, usePlayingKey } from "../../state/playback";
import { mirrorCollections } from "../../state/collections";
import { IconAction, TrackMenus, trackActions } from "../ui/TrackActions";
import { errorMessage, toast } from "../../state/toasts";
import type { HomeTrack } from "../../state/home";
import type { MobileCard } from "../tabs";
import { SearchField, SearchTopBar, searchBarHeight } from "../ui/SearchTopBar";
import { SearchHistory } from "../ui/SearchHistory";
import { SearchEntityRow, SearchTypes } from "../ui/SearchResults";
import { TrackRow, TrackRowSkeleton } from "../ui/TrackRow";

const skeletons = Array.from({ length: 8 }, (_, i) => i);
const message = "mt-(--mobile-result-message-top) px-(--mobile-page-inset) items-center gap-(--mobile-shortcut-gap)";

function SearchError(props: { message: string; retry: () => void }) {
  return <View class="items-center">
    <Text role="alert" class="text-center text-destructive" style={{ fontSize: token("mobile-track-title-size") }}>{props.message}</Text>
    <Button title="重试" onPress={props.retry} />
  </View>;
}

/** Typing edits a draft. Only submitted text participates in the retained search identity. */
export function SearchPage(props: {
  core: Core; snapshot: PluginSnapshot; active: boolean; back?: () => void; queue: () => void; destination?: string; bottomInset: number;
  open: (item: MobileCard) => void;
}) {
  const search = createSearch({ core: props.core, get snapshot() { return props.snapshot; }, allSources: true, tracksOnly: !!props.destination, active: true, retainOnRefresh: true });
  const draft = signal(""), input = signal<InputRef>(), scroll = createAnimatedValue(0);
  const playing = usePlayingKey(props.core);
  const available = () => search.available().length > 0;
  const sourceTitle = () => search.available().find(s => s.sourceId === search.source())?.title;
  const hasQuery = () => !!search.query() && available();
  const actions = trackActions(props.core), mirror = mirrorCollections(props.core);
  const existing = computed(() => {
    mirror.revision();
    return new Set(props.destination ? (props.core.collections.tracks(props.destination) as HomeTrack[]).map(trackKey) : []);
  });
  function song(track: HomeTrack): HomeTrack {
    return { ...track, title: stripHighlight(track.title), artists: track.artists.map(a =>
      typeof a === "string" ? stripHighlight(a) : { ...a, name: stripHighlight(a.name) }) };
  }
  function row(item: () => any) {
    return <View class="px-(--mobile-page-inset)"><If when={search.kind() === "track"} else={<SearchEntityRow entity={item()} kind={search.kind()} keyword={search.query()} open={props.open} />}>
      <View class="flex-row items-center"><View class="flex-1 min-w-0"><TrackRow track={item()} playing={playing() === trackKey(item())} keyword={search.query()} onPlay={() => void play(item())} /></View>
        <If when={!!props.destination} else={<IconAction title={stripHighlight(item().title) + "的更多操作"} icon="more" press={() => actions.track.set(song(item()))} />}>
          <IconAction title={existing().has(trackKey(item())) ? "已添加" : "添加" + stripHighlight(item().title)} icon={existing().has(trackKey(item())) ? "check" : "plus"}
            selected={existing().has(trackKey(item()))} press={() => props.core.collections.add(props.destination!, [song(item())])} />
        </If></View></If></View>;
  }
  const refresh = createPullRefresh(() => props.active ? search.identity() : undefined, search.first.loading, search.retry);
  const tabsHeight = () => hasQuery() ? token("mobile-search-tabs-height") : 0;
  const firstError = () => String(search.first.error() ?? "");
  let list: ListRef | undefined;

  let focusOnEntry = true;
  effect(() => {
    const field = input();
    if (!props.active) { field?.blur(); return; }
    if (field && focusOnEntry) {
      queueMicrotask(() => {
        if (props.active && focusOnEntry) { focusOnEntry = false; field.focus(); }
      });
    }
  });
  effect(() => {
    search.identity();
    list?.scrollToOffset({ offset: 0, animated: false });
  });
  function edit(value: string) {
    draft.set(value);
    if (!value.trim() && search.query()) search.changeQuery("");
  }
  function submit(value: string) {
    const q = value.trim();
    draft.set(q);
    search.submit(q);
    input()?.blur();
    list?.scrollToOffset({ offset: 0, animated: false });
  }
  async function play(track: HomeTrack) {
    try {
      await playInserted(props.core, song(track));
    } catch (e) { toast.show({ title: "播放失败", description: errorMessage(e), tone: "error" }); }
  }

  type Entry = { item?: any; id?: string; title?: string; note?: string };
  const rows = computed<Entry[]>(() => search.source()
    ? search.results().map(item => ({ item }))
    : search.groups().flatMap(group => [{ id: group.id, title: group.title,
        note: group.error || (!group.items.length ? "没有匹配的结果" : undefined) },
      ...group.items.map(item => ({ item }))]));
  return <View class="flex-1 bg-background">
    <List class="flex-1" ref={node => { list = node; }} scrollValue={scroll} keyboardDismissMode="on-drag"
      each={hasQuery() ? rows() : []} estimatedItemSize={token("mobile-track-height")}
      refreshIndicator={hasQuery() ? refreshIndicator : undefined} pullValue={refresh.pull} refreshing={refresh.refreshing()} onRefresh={refresh.onRefresh()}
      onLoadMore={() => { if (props.active && search.next() && !search.error()) search.requestMore(); }}
      contentStyle={{ paddingBottom: props.bottomInset }}
      header={<View>
        <View class="shrink-0" style={{ height: searchBarHeight(tabsHeight()) }} />
        <If when={hasQuery() && !!search.source()}><View class="flex-row items-center px-(--mobile-page-inset)">
          <Text role="header" class="flex-1 min-w-0 font-semibold text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>{sourceTitle()}</Text>
          <Button title="全部来源" onPress={() => search.selectSource("")} /></View></If>
        <If when={!available()}><View class={message}><Text class="text-center text-muted-foreground" style={{ fontSize: token("mobile-body-size") }}>
          还没有可搜索的来源，前往「我的」添加
        </Text></View></If>
        <If when={!search.query()}>
          <If when={!!search.histories().length} else={<View class={message}><Text class="text-center text-muted-foreground" style={{ fontSize: token("mobile-body-size") }}>
            输入关键词，搜索歌曲、歌手、歌单
          </Text></View>}>
            <SearchHistory words={search.histories()} submit={submit} clear={search.clearHistory} remove={search.removeHistory} />
          </If>
        </If>
        <If when={!!search.sourceError()}><SearchError message={search.sourceError()} retry={() => void search.retrySource()} /></If>
        <If when={hasQuery() && search.first.loading() && !rows().length}>
          <View class="px-(--mobile-page-inset)" accessibilityLabel="正在搜索"><Each of={skeletons}>{() => <TrackRowSkeleton />}</Each></View>
        </If>
        <If when={hasQuery() && !search.first.loading() && !!firstError()}><View class={message}><SearchError message={firstError()} retry={search.retry} /></View></If>
        <If when={hasQuery() && !search.first.loading() && !firstError() && !rows().length}>
          <View class={message}>
            <Text class="text-center text-muted-foreground" style={{ fontSize: token("mobile-track-title-size") }}>{`没有找到“${search.query()}”的相关结果`}</Text>
            <Text class="text-center text-muted-foreground opacity-40" style={{ fontSize: token("mobile-shelf-caption-size") }}>换个关键词或来源试试</Text>
          </View>
        </If>
      </View>}
      footer={<If when={hasQuery() && !!search.results().length && !!search.error()}>
        <SearchError message={search.error()} retry={() => void search.more()} />
      </If>}>
      {entry => <If when={entry().item} else={<>
        <Pressable accessibilityLabel={`查看${entry().title}的全部结果`} onPress={() => search.selectSource(entry().id!)}
          class={`h-(--mobile-touch-target) px-(--mobile-page-inset) flex-row items-center justify-between active:opacity-60 ${focus}`}>
          <Text role="header" class="flex-1 min-w-0 font-semibold text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>{entry().title}</Text>
          <View class="size-(--mobile-touch-target) items-center justify-center"><Icon name="right" small color="muted-foreground" /></View>
        </Pressable>
        <If when={!!entry().note}><Text class="mx-(--mobile-page-inset) text-xs text-muted-foreground">{entry().note}</Text></If>
      </>}>{item => row(item)}</If>}
    </List>
    <If when={hasQuery()}><RefreshIndicator top={searchBarHeight(tabsHeight())} pull={refresh.pull} scroll={scroll} refreshing={refresh.refreshing()} /></If>
    <SearchTopBar back={props.back} scroll={scroll} extraHeight={tabsHeight()}
      tabs={<If when={hasQuery()}><SearchTypes types={search.types()} kind={search.kind()} select={search.switchKind} /></If>}>
      <SearchField inputRef={input.set} value={draft()} onChange={edit} onSubmit={submit} />
    </SearchTopBar><TrackMenus actions={actions} queue={props.queue} />
  </View>;
}
