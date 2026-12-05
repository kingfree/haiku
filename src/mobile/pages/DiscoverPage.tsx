import { homeContentInset, type HomeScroll, homeScrollThrottle } from "../ui/homeScroll";
import { List, signal, Text, token, View, type ListRef } from "nsh";
import { Button, createPullRefresh, RefreshIndicator, refreshIndicator } from "../ui/kit";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "../../state/plugins";
import { useSource, createHome, createHomeSections, sectionRows, type HomeSection } from "../../state/home";
import { usePlayingKey } from "../../state/playback";
import type { MobileCard } from "../tabs";
import { DiscoverShelf, DiscoverSkeleton, feedRowHeight } from "../ui/DiscoverShelves";

const columns = 2;

/** Composes the selected source's shelves beneath the search and source controls. */
export function DiscoverPage(props: {
  scroll: HomeScroll; core: Core; snapshot: PluginSnapshot; active: boolean; source: ReturnType<typeof useSource>; bottomInset: number;
  open: (item: MobileCard) => void;
}) {
  let list: ListRef | undefined;
  const home = createHome(props, shelves => sectionRows(shelves, columns).length, () => list?.scrollToOffset({ offset: 0, animated: false }), { retainOnRefresh: true, source: props.source });
  const sections = createHomeSections(() => home.current()?.shelves ?? [], () => columns);
  const width = signal(0), playing = usePlayingKey(props.core);
  const source = () => home.state.available().find(s => s.id === home.state.selected());
  const refresh = createPullRefresh(() => props.active && source()?.caps.includes("home") ? source()?.id : undefined, home.loading, home.refresh);
  function shelf(section: () => HomeSection) {
    return <DiscoverShelf section={section()} first={section() === sections.rows()[0]} width={width()}
      core={props.core} playingKey={playing()} fallbackCover={home.current()?.fallbackCover} open={props.open} />;
  }
  return <View class="flex-1 bg-background">
    <List scrollValue={props.scroll.y} onScroll={props.scroll.onScroll} scrollEventThrottle={homeScrollThrottle} ref={node => { list = node; }} class="flex-1" each={sections.rest()} keyExtractor={row => row.id}
      onLayout={e => width.set(e.bounds.size.width)} estimatedItemSize={width() ? feedRowHeight(width(), columns) : token("mobile-feed-estimate")}
      contentStyle={{ paddingBottom: props.bottomInset }}
      refreshIndicator={refreshIndicator} pullValue={refresh.pull} refreshing={refresh.refreshing()} onRefresh={refresh.onRefresh()}
      // Requesting three viewports early lets the prefetched page land before a fling reaches the end.
      onLoadMore={home.requestMore} loadMoreThreshold={3}
      header={<View style={{ paddingTop: homeContentInset() }}>
        <If when={!!source() && !source()!.caps.includes("home")}><Text class="p-(--mobile-page-inset) text-muted-foreground">当前来源不提供推荐，可在顶栏切换来源</Text></If>
        <If when={!source()}><Text class="px-(--mobile-page-inset) text-muted-foreground" style={{ fontSize: token("mobile-body-size") }}>暂无音乐来源。请前往「我的」添加来源。</Text></If>
        <If when={home.loading() && !home.current() && !home.refreshing()}><DiscoverSkeleton /></If>
        <If when={!!home.current() && !sections.rows().length && !home.loading()}><Text class="px-(--mobile-page-inset) text-muted-foreground" style={{ fontSize: token("mobile-body-size") }}>此来源暂无推荐内容</Text></If>
        <Each of={sections.lead()} key={row => row.id}>{shelf}</Each>
      </View>}
      footer={<View class="px-(--mobile-page-inset)">
        <If when={home.loadingMore()}><Text class="text-muted-foreground" style={{ fontSize: token("mobile-body-size") }}>正在加载更多推荐…</Text></If>
        <If when={!!home.error() || !!home.moreError()}>
          <Text role="alert" class="text-destructive" style={{ fontSize: token("mobile-body-size") }}>{home.error() || home.moreError()}</Text>
          <Button title="重试" onPress={() => home.error() ? home.refresh() : void home.more()} />
        </If>
      </View>}>
      {shelf}
    </List>
    <If when={!!source()}><RefreshIndicator top={homeContentInset()} pull={refresh.pull} refreshing={refresh.refreshing()} /></If>
  </View>;
}
