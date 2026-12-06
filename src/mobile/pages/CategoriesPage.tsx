import { homeContentInset, type HomeScroll, homeScrollThrottle } from "../ui/homeScroll";
import { computed, createAnimatedValue, List, resource, signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import type { Core } from "haiku/native";
import { categoryPlaylists, type CategoryIndex } from "../../state/categories";
import { detailRoute, type MobileRoute } from "../tabs";
import { ListMessage, NavBar, navBarHeight, Segmented } from "../ui/kit";
import { ShelfCover } from "../ui/ShelfCover";

type Route = Extract<MobileRoute, { kind: "category" }>;
type Group = CategoryIndex["groups"][number];

/** Virtual rows keep long tag catalogs cheap while preserving the source's groups. */
export function CategoriesPage(p: { scroll: HomeScroll; core: Core; source?: { id: string; caps: string[] }; active: boolean; bottom: number; push: (route: MobileRoute) => void }) {
  const supported = () => p.source?.caps.includes("categories.list");
  const catalog = resource(() => p.active && supported() ? p.source!.id : undefined, async source => await p.core.sources.categories(source) as CategoryIndex);
  const rows = computed(() => (catalog()?.groups ?? []).flatMap(group => {
    const pairs: { title: string; items: Group["items"] }[] = [];
    for (let i = 0; i < group.items.length; i += 2) pairs.push({ title: i === 0 ? group.title : "", items: group.items.slice(i, i + 2) });
    return pairs;
  }));
  return <List ref={p.scroll.bindList} scrollValue={p.scroll.y} onScroll={p.scroll.onScroll} scrollEventThrottle={homeScrollThrottle} class="flex-1" each={supported() ? rows() : []} estimatedItemSize={token("mobile-category-row")} contentStyle={{ paddingBottom: p.bottom }}
    header={<View style={{ paddingTop: homeContentInset() }}><If when={!supported()}><ListMessage title="当前来源不支持分类" note="可以在顶栏切换音乐来源" /></If>
      <If when={supported() && !!catalog.error()}><ListMessage title={String(catalog.error())} retry={catalog.refetch} /></If>
      <If when={supported() && !catalog.error() && !rows().length}><ListMessage title={catalog.loading() ? "正在加载分类…" : "此来源暂无分类"} /></If></View>}>
    {row => <View class="mx-(--mobile-page-inset) mb-2">
      <If when={!!row().title}><Text class="mt-4 mb-2 font-semibold text-foreground">{row().title}</Text></If>
      <View class="flex-row gap-2"><Each of={row().items}>{tag => <Button class="h-(--mobile-category-row) flex-1 px-3 rounded-xl bg-mobile-group-surface justify-center active:opacity-60"
        accessibilityLabel={tag().title} onPress={() => p.push({ kind: "category", source: p.source!.id, id: tag().id, title: tag().title })}><Text class="text-foreground">{tag().title}</Text></Button>}</Each>
        <If when={row().items.length === 1}><View class="flex-1" /></If></View></View>}
  </List>;
}

/** Opens the real playlist detail for each entry, retaining its opaque source identity. */
export function CategoryPage(p: { core: Core; route: Route; bottom: number; back: () => void; push: (r: MobileRoute) => void }) {
  const scroll = createAnimatedValue(0), selected = signal("");
  const catalog = resource(() => p.route.source, async s => await p.core.sources.categories(s) as CategoryIndex);
  const sorts = computed(() => (catalog()?.sorts ?? []).map(s => ({ value: s.id, title: s.title })));
  const sort = () => selected() || sorts()[0]?.value || "";
  const data = categoryPlaylists(p.core, () => catalog.loading() ? undefined : JSON.stringify([p.route.source, p.route.id, sort()]));
  const error = () => data.moreError() || (data.first.error() ? String(data.first.error()) : "");
  return <View class="flex-1 bg-background"><List class="flex-1" scrollValue={scroll} each={data.items()} estimatedItemSize={token("mobile-local-row")}
    contentStyle={{ paddingTop: navBarHeight(), paddingBottom: p.bottom }} onLoadMore={() => { if (!error()) data.more(); }}
    header={<If when={sorts().length > 1}><Segmented items={sorts()} value={sort()} choose={selected.set} /></If>}
    footer={<View><If when={!!error()}><ListMessage title={error()} retry={() => data.moreError() ? void data.more() : data.first.refetch()} /></If>
      <If when={!error() && !data.items().length}><ListMessage title={data.first.loading() || catalog.loading() ? "正在加载歌单…" : "此分类暂无歌单"} /></If></View>}>
    {item => <Button class="mx-(--mobile-page-inset) h-(--mobile-local-row) flex-row gap-3 items-center active:opacity-60" accessibilityLabel={item().title} onPress={() => p.push(detailRoute(item()))}>
      <ShelfCover src={item().cover} class="size-14 rounded-lg" /><View class="flex-1"><Text class="font-semibold text-foreground">{item().title}</Text>
        <Text class="text-xs text-muted-foreground">{item().creator}</Text></View></Button>}
  </List><NavBar title={p.route.title} back={p.back} scroll={scroll} /></View>;
}
