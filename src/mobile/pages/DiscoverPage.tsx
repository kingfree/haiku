import { computed, createAnimatedValue, Image, List, signal, Text, token, View, type ListRef } from "nsh";
import { Button } from "nsh/base";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "../../state/plugins";
import { artistCredit, createHome, playFeedTrack, shelfItems, type FeedItem, type HomeShelf } from "../../state/home";
import { Icon } from "../../ui/Icon";
import { focus } from "../../ui/Button";
import { DiscoverSourceTabs } from "../ui/DiscoverSourceTabs";
import { glassMaterial } from "../ui/glassSurface";
import { tabBarClearance } from "../ui/GlassTabBar";

const actionClass = "min-h-(--mobile-touch-target) min-w-(--mobile-touch-target) justify-center active:opacity-75";
const columns = 2;
function rowCount(shelves: HomeShelf[]) {
  return Math.ceil(shelves.reduce((n, shelf) => n + shelfItems(shelf).length, 0) / columns);
}

/** The phone's two-column view of the selected source's real recommendations. */
export function DiscoverPage(props: {
  core: Core; snapshot: PluginSnapshot; active: boolean; onSearch: () => void;
  open: (item: { title: string; cover?: string }) => void;
}) {
  let list: ListRef | undefined;
  const home = createHome(props, rowCount, () => list?.scrollToOffset({ offset: 0, animated: false }));
  const items = computed(() => home.current()?.shelves.flatMap(shelfItems) ?? []);
  const actionError = signal("");
  const scrollY = createAnimatedValue(0);
  const searchOffset = signal(token("mobile-search-height") + 2 * token("mobile-label-gap"));
  const scrollRange = computed(() => [0, Math.max(1, searchOffset())]);
  const tabsY = computed(() => scrollY.interpolate({
    inputRange: scrollRange(), outputRange: [searchOffset(), 0], extrapolate: "clamp",
  }));
  const glassOpacity = computed(() => scrollY.interpolate({
    inputRange: scrollRange(), outputRange: [0, 1], extrapolate: "clamp",
  }));
  const hasSources = () => home.state.available().length > 0;
  const searchHitInset = () => (token("mobile-touch-target") - token("mobile-search-height")) / 2;
  const source = () => home.state.available().find(s => s.id === home.state.selected());
  async function open(card: FeedItem) {
    actionError.set("");
    try {
      if (card.kind === "tracks") await playFeedTrack(props.core, card);
      else if (card.kind === "entries" && card.item.to.reference.kind === "radio") {
        const ref = card.item.to.reference;
        await props.core.player.startRadio(ref.source, ref.id);
      } else props.open(card.item);
    } catch (e) { actionError.set(String(e)); }
  }
  async function choose(id: string) {
    if (id === home.state.selected()) return;
    actionError.set("");
    try { await home.state.select(id); } catch (e) { actionError.set(String(e)); }
  }
  return <View class="flex-1 bg-background">
    <List ref={node => { list = node; }} class="flex-1" each={items()} keyExtractor={card => card.key}
      numColumns={columns} scrollValue={scrollY} estimatedItemSize={token("mobile-feed-estimate")}
      contentStyle={{ paddingHorizontal: token("mobile-page-inset"),
        paddingBottom: tabBarClearance(), gap: token("mobile-card-gap") }}
      refreshing={home.refreshing()} onRefresh={() => { if (source() && !home.loading()) home.refresh(); }}
      onLoadMore={home.requestMore}
      header={<View>
        <View class="py-(--mobile-label-gap)" onLayout={e => searchOffset.set(e.bounds.size.height)}>
          <Button accessibilityLabel="搜索歌曲、歌手、歌单" onPress={props.onSearch}
            hitSlop={{ top: searchHitInset(), bottom: searchHitInset() }}
            class={`h-(--mobile-search-height) flex-row items-center px-(--mobile-card-gap) gap-(--mobile-label-gap) rounded-full bg-muted active:opacity-75 ${focus}`}>
            <Icon name="search" class="size-(--mobile-header-icon-size)" color="muted-foreground" />
            <Text class="text-muted-foreground" style={{ fontSize: token("mobile-header-text-size"), numberOfLines: 1 }}>搜索歌曲、歌手、歌单…</Text>
          </Button>
        </View>
        <If when={hasSources()}><View class="h-(--mobile-source-tabs-height) pointer-events-none" /></If>
        <If when={!source()}><Text class="text-muted-foreground">暂无音乐来源。请前往「我的」添加来源。</Text></If>
        <If when={home.loading() && !home.current() && !home.refreshing()}><Text class="text-muted-foreground">正在加载推荐…</Text></If>
        <If when={!!home.current() && !items().length && !home.loading()}><Text class="text-muted-foreground">此来源暂无推荐内容</Text></If>
      </View>}
      footer={<View>
        <If when={!!actionError()}><Text role="alert" class="text-destructive">{actionError()}</Text></If>
        <If when={home.loadingMore()}><Text class="text-muted-foreground">正在加载更多推荐…</Text></If>
        <If when={!!home.error() || !!home.moreError()}>
          <Text role="alert" class="text-destructive">{home.error() || home.moreError()}</Text>
          <Button class={actionClass} onPress={() => home.error() ? home.refresh() : void home.more()}>
            <Text class="text-primary">重试</Text>
          </Button>
        </If>
      </View>}>
      {card => <Button class="w-full gap-(--mobile-label-gap) items-stretch active:opacity-75"
        accessibilityLabel={card().kind === "tracks" ? `播放${card().item.title}` : card().item.title}
        onPress={() => void open(card())}>
        <View class="w-full aspect-square rounded-(--radius-panel) bg-muted overflow-hidden items-center justify-center">
          <If when={!!card().item.cover}><Image src={card().item.cover} class="absolute inset-0" style={{ objectFit: "cover" }} /></If>
          <If when={!card().item.cover}><Icon name="music" color="muted-foreground" /></If>
        </View>
        <Text class="text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>{card().item.title}</Text>
        <If when={card().kind === "tracks"}>
          <Text class="w-full text-xs text-muted-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>
            {artistCredit(card().item.artists)}
          </Text>
        </If>
      </Button>}
    </List>
    <If when={hasSources()}>
      <View class="absolute top-0 left-0 right-0 px-(--mobile-page-inset)"
        style={{ pointerEvents: "box-none", transform: [{ translateY: tabsY() }] }}>
        <View class="absolute inset-0 border-b border-border pointer-events-none"
          style={{ ...glassMaterial(), opacity: glassOpacity() }} />
        <DiscoverSourceTabs sources={home.state.available()} selected={home.state.selected()} onSelect={choose} />
      </View>
    </If>
  </View>;
}
