import { createHome, createHomeSections, sectionRows, useSource, type FeedItem, type HomeSection } from "../state/home";
import { cleanup, effect, List, resource, Scroll, signal, Text, token, View, type ListRef, type ScrollRef } from "nsh";
import type { Core } from "haiku/native";
import type { PluginSnapshot } from "../state/plugins";
import type { Route } from "../shell/navigation";
import { Button } from "../ui/Button";
import { CardShelf, CategoryChip, CategoryGroup, ErrorState, HomeSkeleton, Shelf, Spinner } from "../ui/Discovery";
import { EmptyState } from "../ui/EmptyState";
import { entityRoute } from "./SourceContent";
import { CategoryDetail, type CategoryPlaylist } from "./CategoryDetail";
import { feedGap, FeedRow } from "./HomeFeed";
import { usePageRefresh } from "../shell/pageRefresh";
import { usePageSource } from "../shell/pageSource";
import { HomeEntries } from "./HomeEntries";
import { HomeTracks } from "./HomeTracks";
import { navigationScroll, NavigationScrollArea, NavigationScrollHeader } from "../ui/Chrome";
type Categories={groups:{title:string;items:{id:string;title:string}[]}[];sorts?:{id:string;title:string}[]};
type Props={core:Core;active:boolean;snapshot:PluginSnapshot;route:Route;navigate:(route:Route)=>void;settings:()=>void};
function useToolbarSource(active:()=>boolean,state:ReturnType<typeof useSource>,onChange?:()=>void) {
  usePageSource({
    active, items:state.available, value:state.selected,
    select:(id)=>{onChange?.();void state.select(id).catch(console.error);},
  });
}
function MissingSource(props:{settings:()=>void}) {return <EmptyState title="还没有可用来源" description="在设置中启用支持此功能的音乐来源。" action={{label:"管理来源…",onPress:props.settings}} />;}
export function HomePage(props:Props) {
  const scrolled = navigationScroll(() => props.active);
  let list: ListRef | undefined;
  const resetScroll = () => {
    list?.scrollToOffset({ offset: 0, animated: false });
    scrolled(false);
  };
  const feedWidth=signal(0);
  const columns=()=>Math.max(1,Math.floor((feedWidth()+feedGap)/(token("listening-cover-size")+feedGap)));
  const feed = createHome(props, shelves => sectionRows(shelves, columns()).length, resetScroll);
  const { state, current, refresh, refreshing, more, moreError, loadingMore } = feed;
  useToolbarSource(() => props.active, state);
  // Most rows are feed rows: a square cover as wide as its column, a title line and the row's bottom padding.
  const rowEstimate=()=>feedWidth()>0?Math.round((feedWidth()-feedGap*(columns()-1))/columns())+42:200;
  const { lead, rest } = createHomeSections(() => current()?.shelves ?? [], columns);
  const openFeed=(e:FeedItem)=>e.kind==="entries"?link(e.item.to):props.navigate(entityRoute(e.item));
  usePageRefresh(() => props.active, { run: refresh, disabled: () => !state.selected() || feed.loading() });
  function link(link:any) {
    const ref=link.reference;
    if(ref.kind==="category"){props.navigate({kind:"categories",source:ref.source,category:ref.id});return;}
    if(ref.kind==="radio") {void props.core.player.startRadio(ref.source,ref.id??null).catch(console.error);return;}
    props.navigate(entityRoute(link));
  }
  function section(s:()=>HomeSection){
    return <View class="pb-6"><Shelf id={`shelf-${s().id}`} title={s().continued?"":s().title} tight={s().continued} more={s().more?()=>link(s().more):undefined}>
      <If when={!!s().feed}><FeedRow core={props.core} items={s().feed!} columns={columns()} open={openFeed} /></If>
      <If when={!s().feed&&s().kind==="tracks"}><HomeTracks core={props.core} tracks={s().items} active={props.active} width={feedWidth()} /></If>
      <If when={!s().feed&&s().kind==="entries"}><HomeEntries core={props.core} entries={s().entries} active={props.active}
        fallbackCover={current()?.fallbackCover} open={e=>link(e.to)} /></If>
      <If when={!s().feed&&s().kind!=="tracks"&&s().kind!=="entries"}><CardShelf items={s().items}
        listening hideTitle={s().kind==="toplists"} open={e=>props.navigate(entityRoute(e))} /></If>
    </Shelf></View>;
  }
  return <View testID="page-home" class="flex-1 min-h-0" style={{display:props.active?"flex":"none",flexDirection:"column"}}>
    <NavigationScrollArea>
    <List ref={node=>{list=node;}} testID="home-scroll" class="flex-1" each={rest()} keyExtractor={s=>s.id} onScroll={e=>scrolled(e.offset.y>0)}
      onLayout={e=>feedWidth.set(Math.max(0,e.bounds.size.width-token("content-inset-left")-token("content-inset-right")))}
      estimatedItemSize={rowEstimate()} loadMoreThreshold={2} onLoadMore={feed.requestMore}
      contentClass="pl-(--content-inset-left) pr-(--content-inset-right) pb-(--dock-scroll-clearance)"
      header={<NavigationScrollHeader>
        <If when={!state.available().length}><MissingSource settings={props.settings} /></If>
        <If when={feed.loading()&&!current()&&refreshing()}><Spinner label="正在刷新推荐…" /></If>
        <If when={feed.loading()&&!current()&&!refreshing()}><HomeSkeleton label="正在加载推荐" columns={columns()} /></If>
        <If when={!!feed.error()}><ErrorState cached={!!current()} message={feed.error()} retry={refresh} /></If>
        <If when={!!current()&&!current().shelves.length}><Text class="text-sm text-muted-foreground">此来源暂无推荐内容</Text></If>
        <Each of={lead()} key={s=>s.id}>{section}</Each>
      </NavigationScrollHeader>}
      footer={<View>
        <If when={loadingMore()}><Spinner label="正在加载更多推荐" /></If>
        <If when={!!moreError()}><ErrorState message={moreError()} retry={()=>void more()} /></If>
        <If when={!!current()?.next&&!loadingMore()&&!moreError()}>
          <Button label="加载更多推荐" size="sm" variant="ghost" onPress={()=>void more()} />
        </If>
      </View>}>
        {section}
    </List>
    </NavigationScrollArea>
  </View>;
}
export function CategoriesPage(props:Props) {
  const state=useSource(props,"categories.list","categorySourceId"), category=signal(""),title=signal(""),sort=signal("");
  useToolbarSource(()=>props.active,state,()=>{category.set("");sort.set("");props.navigate({kind:"categories"});});
  const scrolled=navigationScroll(()=>props.active);
  let scroll:ScrollRef|undefined;
  const items=signal<CategoryPlaylist[]>([]),total=signal<number|null>(null),next=signal<string|null>(null),moreError=signal(""),busy=signal(false);
  let epoch=0,closed=false;cleanup(()=>{closed=true;epoch++;});
  effect(()=>{
    const r=props.route;
    if(r.kind==="categories"){
      if(r.source)state.selected.set(r.source);
      category.set(r.category??"");
      if(!r.category)title.set("");
    }
  });
  effect(()=>{category();scroll?.scrollTo({y:0,animated:false});scrolled(false);});
  const groups=resource(()=>props.active&&state.selected()?state.selected():undefined,async s=>await props.core.sources.categories(s) as Categories);
  const currentGroup=()=>groups()?.groups.find(g=>g.items.some(c=>c.id===category()));
  const categoryTitle=()=>currentGroup()?.items.find(c=>c.id===category())?.title || title() || "分类歌单";
  const sourceName=()=>state.available().find(s=>s.id===state.selected())?.title;
  effect(()=>{const sorts=groups()?.sorts??[];if(!sorts.some((s:any)=>s.id===sort()))sort.set(sorts[0]?.id??"");});
  const identity=()=>props.active&&state.selected()&&category()?JSON.stringify([state.selected(),category(),sort()]):undefined;
  const result=resource(identity,async key=>{
    const v=++epoch;items.set([]);total.set(null);next.set(null);moreError.set("");busy.set(false);
    const [s,c,o]=JSON.parse(key);const page=await props.core.sources.categoryPlaylists(s,c,o||null,null) as any;
    if(!closed&&v===epoch&&identity()===key){
      items.set(page.items);
      next.set(page.next??null);
      total.set(typeof page.total==="number"?page.total:null);
    }
  });
  async function more(){const key=identity(),v=epoch,cursor=next();if(!key||!cursor||busy())return;busy.set(true);moreError.set("");
    try{const [s,c,o]=JSON.parse(key);const page=await props.core.sources.categoryPlaylists(s,c,o||null,cursor) as any;
      if(!closed&&v===epoch&&identity()===key){
        items.set([...items(),...page.items]);
        next.set(page.next??null);
        if(typeof page.total==="number")total.set(page.total);
      }}
    catch(e){if(v===epoch)moreError.set(String(e));}finally{if(v===epoch)busy.set(false);}}
  function choose(id:string,name:string){
    title.set(name);
    category.set(id);
    props.navigate({kind:"categories",source:state.selected()||undefined,category:id});
  }
  usePageRefresh(() => props.active, {
    run: () => { groups.refetch(); if (category()) result.refetch(); },
    disabled: () => !state.selected() || groups.loading() || result.loading() || busy(),
  });
  return <View testID="page-categories" class="flex-1 min-h-0" style={{display:props.active?"flex":"none",flexDirection:"column"}}>
    <NavigationScrollArea>
      <If when={!category()}>
        <Scroll ref={node=>{scroll=node;}} testID="categories-scroll" class="flex-1" onScroll={e=>scrolled(e.offset.y>0)}
          contentClass="flex-col pl-(--content-inset-left) pr-(--content-inset-right) pb-(--dock-scroll-clearance)">
          <NavigationScrollHeader class="gap-4">
            <If when={!state.available().length}><MissingSource settings={props.settings} /></If>
            <If when={!!groups.error()}><ErrorState message={String(groups.error())} retry={()=>groups.refetch()} /></If>
            <If when={groups.loading()}><Spinner label="正在加载分类…" /></If>
            <Each of={groups()?.groups??[]} key={g=>g.title}>{g=><CategoryGroup id={`tags-${g().title}`} title={g().title}><View class="flex-row flex-wrap gap-2"><Each of={g().items} key={c=>c.id}>{c=><CategoryChip label={c().title} onPress={()=>choose(c().id,c().title)} />}</Each></View></CategoryGroup>}</Each>
          </NavigationScrollHeader>
        </Scroll>
      </If>
      <If when={!!category()}>
        <CategoryDetail
          categoryId={category()}
          title={categoryTitle()}
          siblings={currentGroup()?.items??[]}
          sourceName={sourceName()}
          sorts={groups()?.sorts??[]}
          sort={sort()}
          onSort={v=>sort.set(v)}
          onSelectCategory={choose}
          items={items()}
          total={total()}
          loading={result.loading()}
          error={result.error()?String(result.error()):""}
          onRetry={()=>result.refetch()}
          hasMore={!!next()}
          busy={busy()}
          moreError={moreError()}
          onMore={()=>void more()}
          onOpen={item=>props.navigate(entityRoute(item))}
          onScrolled={scrolled}
        />
      </If>
    </NavigationScrollArea>
  </View>;
}
