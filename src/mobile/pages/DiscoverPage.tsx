import { computed, Image, List, signal, Text, token, View, type ListRef } from "nsh";
import { Button, Sheet } from "nsh/base";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "../../state/plugins";
import { artistCredit, createHome, playFeedTrack, shelfItems, type FeedItem, type HomeShelf } from "../../state/home";
import { Icon } from "../../ui/Icon";
import { tabBarClearance } from "../ui/GlassTabBar";

const actionClass = "min-h-(--mobile-touch-target) min-w-(--mobile-touch-target) justify-center active:opacity-75";
const columns = 2;
function rowCount(shelves: HomeShelf[]) {
  return Math.ceil(shelves.reduce((n, shelf) => n + shelfItems(shelf).length, 0) / columns);
}

/** The phone's two-column view of the selected source's real recommendations. */
export function DiscoverPage(props: {
  core: Core; snapshot: PluginSnapshot; active: boolean; open: (item: { title: string; cover?: string }) => void;
}) {
  let list: ListRef | undefined;
  const home = createHome(props, rowCount, () => list?.scrollToOffset({ offset: 0, animated: false }));
  const items = computed(() => home.current()?.shelves.flatMap(shelfItems) ?? []);
  const picking = signal(false), actionError = signal("");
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
    picking.set(false);
    actionError.set("");
    try { await home.state.select(id); } catch (e) { actionError.set(String(e)); }
  }
  return <View class="flex-1 bg-background">
    <View class="flex-row items-center justify-between p-(--mobile-page-inset)">
      <Text role="header" class="font-bold text-foreground" style={{ fontSize: token("mobile-title-size") }}>发现</Text>
      <If when={!!source()}><Button class={actionClass} accessibilityLabel="选择音乐来源" onPress={() => picking.set(true)}>
        <View class="flex-row items-center gap-(--mobile-label-gap)">
          <Text class="text-foreground">{source()?.title}</Text><Icon name="down" small />
        </View>
      </Button></If>
    </View>
    <List ref={node => { list = node; }} class="flex-1" each={items()} keyExtractor={card => card.key}
      numColumns={columns} estimatedItemSize={token("mobile-feed-estimate")}
      contentStyle={{ paddingHorizontal: token("mobile-page-inset"), paddingBottom: tabBarClearance(), gap: token("mobile-card-gap") }}
      refreshing={home.refreshing()} onRefresh={() => { if (source() && !home.loading()) home.refresh(); }}
      onLoadMore={home.requestMore}
      header={<View>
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
    <Sheet open={picking()} side="bottom" accessibilityLabel="选择音乐来源"
      onOpenChange={({ open }) => picking.set(open)} backdropClass="bg-foreground/40"
      popupClass="bg-background rounded-t-(--radius-surface) p-(--mobile-page-inset)">
      <Text role="header" class="font-semibold text-foreground">选择音乐来源</Text>
      <Each of={home.state.available()} key={s => s.id}>{s =>
        <Button class={actionClass} onPress={() => void choose(s().id)}>
          <View class="flex-row items-center justify-between">
            <Text class="text-foreground">{s().title}</Text>
            <If when={s().id === home.state.selected()}><Icon name="check" color="primary" /></If>
          </View>
        </Button>
      }</Each>
    </Sheet>
  </View>;
}
