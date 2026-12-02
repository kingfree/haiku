import { computed, createAnimatedValue, effect, List, signal, Text, token, View, type InputRef, type ListRef } from "nsh";
import { Button, createPullRefresh, RefreshIndicator, refreshIndicator } from "../ui/kit";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "../../state/plugins";
import { createSearch, stripHighlight } from "../../state/search";
import { playInserted, trackKey, usePlayingKey } from "../../state/playback";
import { errorMessage, toast } from "../../state/toasts";
import type { HomeTrack } from "../../state/home";
import type { MobileCard } from "../tabs";
import { SearchField, SearchTopBar, searchBarHeight } from "../ui/SearchTopBar";
import { SourcePicker } from "../ui/SourcePicker";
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
  core: Core; snapshot: PluginSnapshot; active: boolean; back?: () => void; bottomInset: number;
  open: (item: MobileCard) => void;
}) {
  const search = createSearch({ core: props.core, get snapshot() { return props.snapshot; }, active: true, retainOnRefresh: true });
  const draft = signal(""), input = signal<InputRef>(), scroll = createAnimatedValue(0);
  const playing = usePlayingKey(props.core);
  const selectedSource = computed(() => search.sourceOptions().find(s => s.id === search.source()));
  const hasQuery = () => !!search.query() && !!selectedSource();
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
      await playInserted(props.core, {
        ...track, title: stripHighlight(track.title),
        artists: track.artists.map(artist => typeof artist === "string"
          ? stripHighlight(artist) : { ...artist, name: stripHighlight(artist.name) }),
      });
    } catch (e) { toast.show({ title: "播放失败", description: errorMessage(e), tone: "error" }); }
  }

  return <View class="flex-1 bg-background">
    <List class="flex-1" ref={node => { list = node; }} scrollValue={scroll} keyboardDismissMode="on-drag"
      each={hasQuery() ? search.results() : []} estimatedItemSize={token("mobile-track-height")}
      refreshIndicator={hasQuery() ? refreshIndicator : undefined} pullValue={refresh.pull} refreshing={refresh.refreshing()} onRefresh={refresh.onRefresh()}
      onLoadMore={() => { if (props.active && search.next() && !search.error()) search.requestMore(); }}
      contentStyle={{ paddingBottom: props.bottomInset }}
      header={<View>
        <View class="shrink-0" style={{ height: searchBarHeight(tabsHeight()) }} />
        <If when={!selectedSource()}><View class={message}><Text class="text-center text-muted-foreground" style={{ fontSize: token("mobile-body-size") }}>
          还没有可搜索的来源，前往「我的」添加
        </Text></View></If>
        <If when={!!selectedSource() && !hasQuery()}>
          <If when={!!search.histories().length} else={<View class={message}><Text class="text-center text-muted-foreground" style={{ fontSize: token("mobile-body-size") }}>
            输入关键词，搜索歌曲、歌手、歌单
          </Text></View>}>
            <SearchHistory words={search.histories()} submit={submit} clear={search.clearHistory} remove={search.removeHistory} />
          </If>
        </If>
        <If when={!!search.sourceError()}><SearchError message={search.sourceError()} retry={() => void search.retrySource()} /></If>
        <If when={hasQuery() && search.first.loading() && !search.results().length}>
          <View class="px-(--mobile-page-inset)" accessibilityLabel="正在搜索"><Each of={skeletons}>{() => <TrackRowSkeleton />}</Each></View>
        </If>
        <If when={hasQuery() && !search.first.loading() && !!firstError()}><View class={message}><SearchError message={firstError()} retry={search.retry} /></View></If>
        <If when={hasQuery() && !search.first.loading() && !firstError() && !search.results().length}>
          <View class={message}>
            <Text class="text-center text-muted-foreground" style={{ fontSize: token("mobile-track-title-size") }}>{`没有找到“${search.query()}”的相关结果`}</Text>
            <Text class="text-center text-muted-foreground opacity-40" style={{ fontSize: token("mobile-shelf-caption-size") }}>换个关键词或来源试试</Text>
          </View>
        </If>
      </View>}
      footer={<If when={hasQuery() && !!search.results().length && !!search.error()}>
        <SearchError message={search.error()} retry={() => void search.more()} />
      </If>}>
      {item => <View class="px-(--mobile-page-inset)">
        <If when={search.kind() === "track"} else={<SearchEntityRow entity={item()} kind={search.kind()} keyword={search.query()} open={props.open} />}>
          <TrackRow track={item()} playing={playing() === trackKey(item())} trailing="play" keyword={search.query()} onPlay={() => void play(item())} />
        </If>
      </View>}
    </List>
    <If when={hasQuery()}><RefreshIndicator top={searchBarHeight(tabsHeight())} pull={refresh.pull} refreshing={refresh.refreshing()} /></If>
    <SearchTopBar back={props.back} scroll={scroll} extraHeight={tabsHeight()}
      tabs={<If when={hasQuery()}><SearchTypes types={search.types()} kind={search.kind()} select={search.switchKind} /></If>}>
      <SearchField inputRef={input.set} value={draft()} onChange={edit} onSubmit={submit} />
      <If when={!!selectedSource()}><SourcePicker current={selectedSource()!} sources={search.sourceOptions()} onSelect={search.selectSource} /></If>
    </SearchTopBar>
  </View>;
}
