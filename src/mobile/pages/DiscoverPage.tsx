import { homeContentInset, type HomeScroll, homeScrollThrottle } from "../ui/homeScroll";
import { colorScheme, computed, List, signal, Text, token, View, type ListRef } from "nsh";
import { Button, createPullRefresh, RefreshIndicator, refreshIndicator } from "../ui/kit";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "../../state/plugins";
import { useSource, createHome } from "../../state/home";
import { usePlaybackHead } from "../../state/playback";
import { playlistAccent } from "../../ui/theme";
import { hexToOklch, oklch } from "../../ui/theme/palette";
import type { MobileCard } from "../tabs";
import { createEditorialSections, editorialRowHeight, editorialSectionRows, type EditorialSection } from "../ui/DiscoverFeed";
import { DiscoverShelf, DiscoverSkeleton } from "../ui/DiscoverShelves";

function topHeroGradient(accent: string | undefined, dark: boolean) {
  const [, chroma, hue] = accent ? hexToOklch(accent) : [0, 0, 0];
  if (chroma < 0.02) return null;
  const shift = (deg: number) => (hue + deg + 360) % 360;
  const stop = (l: number, cScale: number, maxC: number, deg: number, alpha: number) =>
    oklch(l, Math.min(chroma * cScale, maxC), shift(deg), alpha);
  return dark
    ? `linear-gradient(to bottom, ${stop(0.26, 0.72, 0.075, 0, 0.88)} 0%, ${stop(0.21, 0.50, 0.052, 12, 0.56)} 44%, ${stop(0.17, 0.30, 0.032, 22, 0.20)} 76%, #00000000 100%)`
    : `linear-gradient(to bottom, ${stop(0.93, 0.55, 0.062, 0, 0.92)} 0%, ${stop(0.955, 0.38, 0.042, 12, 0.62)} 44%, ${stop(0.975, 0.22, 0.024, 22, 0.22)} 76%, #00000000 100%)`;
}

/** Composes the selected source's hero poster stage, shelves, and editorial waterfall. */
export function DiscoverPage(props: {
  scroll: HomeScroll; core: Core; snapshot: PluginSnapshot; active: boolean; source: ReturnType<typeof useSource>; bottomInset: number;
  open: (item: MobileCard) => void;
}) {
  let list: ListRef | undefined;
  const home = createHome(props, shelves => editorialSectionRows(shelves).length, () => list?.scrollToOffset({ offset: 0, animated: false }), { retainOnRefresh: true, source: props.source });
  const sections = createEditorialSections(() => home.current()?.shelves ?? []);
  const width = signal(0), heroCover = signal<string | undefined>(undefined);
  const playback = usePlaybackHead(props.core);
  const source = () => home.state.available().find(s => s.id === home.state.selected());
  const refresh = createPullRefresh(() => props.active && source()?.caps.includes("home") ? source()?.id : undefined, home.loading, home.refresh);

  // Color the top hero sky from the currently visible poster artwork.
  const readAccent = playlistAccent(props.core, heroCover, () => home.state.selected(), "all");
  const heroSky = computed(() => topHeroGradient(readAccent()?.primary, colorScheme() === "dark"));
  const auraOpacity = computed(() => props.scroll.y.interpolate({
    inputRange: [0, 260],
    outputRange: [1, 0],
    extrapolate: "clamp",
  }));

  function shelf(section: () => EditorialSection) {
    return <DiscoverShelf section={section()} first={section() === sections.rows()[0]} width={width()}
      core={props.core} playingKey={playback().key} isPlaying={playback().playing} fallbackCover={home.current()?.fallbackCover}
      open={props.open} onHeroCover={heroCover.set} />;
  }
  return <View class="flex-1 bg-background">
    <If when={!!heroSky()}>
      <View class="absolute inset-x-0 top-0 pointer-events-none"
        style={{ height: homeContentInset() + 260, opacity: auraOpacity(), backgroundImage: heroSky()! }} />
    </If>
    <List scrollValue={props.scroll.y} onScroll={props.scroll.onScroll} scrollEventThrottle={homeScrollThrottle} ref={node => { list = node; props.scroll.bindList(node); }} class="flex-1" each={sections.rows()} keyExtractor={row => row.id}
      onLayout={e => width.set(e.bounds.size.width)} estimatedItemSize={width() ? editorialRowHeight(width()) : token("mobile-feed-estimate")}
      contentStyle={{ paddingBottom: props.bottomInset }}
      refreshIndicator={refreshIndicator} pullValue={refresh.pull} refreshing={refresh.refreshing()} onRefresh={refresh.onRefresh()}
      // Requesting three viewports early lets the prefetched page land before a fling reaches the end.
      onLoadMore={home.requestMore} loadMoreThreshold={3}
      header={<View style={{ paddingTop: homeContentInset() }}>
        <If when={!!source() && !source()!.caps.includes("home")}><Text class="p-(--mobile-page-inset) text-muted-foreground">当前来源不提供推荐，可在顶栏切换来源</Text></If>
        <If when={!source()}><Text class="px-(--mobile-page-inset) text-muted-foreground" style={{ fontSize: token("mobile-body-size") }}>暂无音乐来源。请前往「我的」添加来源。</Text></If>
        <If when={home.loading() && !home.current() && !home.refreshing()}><DiscoverSkeleton /></If>
        <If when={!!home.current() && !sections.rows().length && !home.loading()}><Text class="px-(--mobile-page-inset) text-muted-foreground" style={{ fontSize: token("mobile-body-size") }}>此来源暂无推荐内容</Text></If>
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
    <If when={!!source()}><RefreshIndicator top={homeContentInset()} pull={refresh.pull} scroll={props.scroll.y} refreshing={refresh.refreshing()} /></If>
  </View>;
}
