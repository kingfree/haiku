import { createSettings } from "../state/settings";
import { backupSettings } from "../state/backupSettings";
import { MePage } from "./pages/MePage";
import { createHomeScroll } from "./ui/homeScroll";
import { GlassTabs } from "./ui/GlassTabs";
import { NavBar, navBarHeight, ScrollBackplate } from "./ui/kit";
import { SettingsScreen } from "./pages/settings";
import type { SettingsContext } from "./pages/settings/context";
import { createAnimatedValue, effect, Image, nativeComponent, platform, safeArea, token, Scroll, signal, Text, View } from "nsh";
import { hexToOklch } from "../ui/theme/palette";
import { Button, createNavStack, NavPage, NavStack, type StatusBar } from "nsh/base";
import { createPlugins } from "../state/plugins";
import { createAppearance } from "../ui/theme";
import { PlaylistsPage } from "./pages/PlaylistsPage";
import { SearchPage } from "./pages/SearchPage";
import { DiscoverPage } from "./pages/DiscoverPage";
import { MiniPlayer, PlaybackQueue } from "./ui/MiniPlayer";
import { NowPlayingPage } from "./pages/NowPlayingPage";
import { createMobilePlayback } from "./playback";
import type { Core } from "haiku/native";
import { ToastOutlet } from "../ui/Toaster";
import { SourceDetailPage } from "./pages/SourceDetailPage";
import { detailRoute, type MobileRoute } from "./tabs";
import { Icon } from "../ui/Icon";
import { useSource } from "../state/home";
import type { PluginSnapshot } from "../state/plugins";
import { errorMessage, toast } from "../state/toasts";
import { SearchField } from "./ui/SearchTopBar";
import { SourcePicker } from "./ui/SourcePicker";
import { CategoriesPage, CategoryPage } from "./pages/CategoriesPage";
import { FavoritesPage, LocalDetailPage } from "./pages/FavoritesPage";

const AwakeView = nativeComponent("haiku.AwakeView", { props: [] });

function MobileTransport(props: { core: Core; queueOpen: import("nsh").Signal<boolean>; hideBar: boolean; keepAwake: boolean; expanded: boolean; setExpanded: (value: boolean) => void; setVisible: (value: boolean) => void }) {
  const player = createMobilePlayback(props.core, props.queueOpen);
  effect(() => {
    const visible = !!player.current();
    props.setVisible(visible);
    if (!visible) props.setExpanded(false);
  });
  return <>
    <If when={platform.os === "android" && props.keepAwake && player.playing()}><AwakeView class="absolute size-px pointer-events-none" /></If>
    <If when={!props.hideBar && !props.expanded}><MiniPlayer player={player} onOpen={() => props.setExpanded(true)} /></If>
    <If when={props.expanded && !!player.current()}><NowPlayingPage player={player} onClose={() => props.setExpanded(false)} /></If>
    <PlaybackQueue player={player} />
  </>;
}

function PlaceholderPage(p: { title: string; message: string; bottom: number; cover?: string; back?: () => void; statusBar: StatusBar }) {
  const scroll = createAnimatedValue(0);
  return <NavPage title={p.title} statusBar={p.statusBar} headerVisible={false}><View class="flex-1 bg-background">
    <Scroll class="flex-1" scrollValue={scroll} contentClass="px-(--mobile-page-inset) gap-(--mobile-card-gap)"
      contentStyle={{ paddingTop: navBarHeight() + 16, paddingBottom: p.bottom }}>
      <If when={!!p.cover}><Image src={p.cover!} class="w-full aspect-square rounded-(--radius-panel)" style={{ objectFit: "cover" }} /></If>
      <Text class="text-muted-foreground">{p.message}</Text></Scroll>
    <NavBar scroll={scroll} title={p.title} back={p.back} /></View></NavPage>;
}

const titles = ["推荐", "歌单", "分类", "收藏"];

function Home(p: { core: Core; snapshot: PluginSnapshot; active: boolean; bottom: number; push: (route: MobileRoute) => void }) {
  const tab = signal(0), sources = useSource(p, undefined, "homeSourceId");
  const current = () => sources.available().find(s => s.id === sources.selected());
  const active = (i: number) => p.active && tab() === i;
  const panel = (i: number) => tab() === i ? "flex-1" : "hidden";
  const scrolls = titles.map(() => createHomeScroll());
  const selectedScroll = () => scrolls[tab()];
  const searchHeight = () => token("mobile-discover-bar-height");
  const tabsHeight = () => token("mobile-home-tabs");
  return <View class="flex-1 bg-background">
    <View class={panel(0)}><DiscoverPage scroll={scrolls[0]} core={p.core} snapshot={p.snapshot} source={sources} active={active(0)} bottomInset={p.bottom} open={card => p.push(detailRoute(card))} /></View>
    <View class={panel(1)}><PlaylistsPage scroll={scrolls[1]} core={p.core} snapshot={p.snapshot} sourceId={sources.selected()} active={active(1)} bottomInset={p.bottom} open={p.push} /></View>
    <View class={panel(2)}><CategoriesPage scroll={scrolls[2]} core={p.core} source={current()} active={active(2)} bottom={p.bottom} push={p.push} /></View>
    <View class={panel(3)}><FavoritesPage scroll={scrolls[3]} core={p.core} bottom={p.bottom} push={p.push} /></View>
    <ScrollBackplate scroll={selectedScroll().y} height={safeArea().top + tabsHeight()}
      fadeRange={[searchHeight(), searchHeight() + token("mobile-discover-bar-fade")]} />
    <View class="absolute inset-x-0 overflow-hidden" style={{ top: safeArea().top, height: searchHeight() + token("mobile-touch-target"), pointerEvents: "box-none" }}>
      <View style={{ transform: [{ translateY: selectedScroll().translateY() }], pointerEvents: "box-none" }}>
        <View class="h-(--mobile-discover-bar-height) flex-row items-center px-(--mobile-page-inset) gap-(--mobile-page-inset)">
          <SearchField onOpen={() => p.push({ kind: "search" })} trailing={<If when={!!current()} else={<Button accessibilityLabel="添加音乐来源" class="size-(--mobile-source-button-size) rounded-full items-center justify-center active:opacity-60"
            hitSlop={(token("mobile-touch-target") - token("mobile-source-button-size")) / 2} onPress={() => p.push({ kind: "setting", page: "plugins", title: "来源与插件" })}><Icon name="radio" small /></Button>}>
            <SourcePicker sources={sources.available()} current={current()!} onSelect={id => void sources.select(id).catch(e => toast.show({ title: "保存来源失败", description: errorMessage(e), tone: "error" }))} /></If>} />
          <Button class="size-(--mobile-row-icon) items-center justify-center active:opacity-60" accessibilityLabel="设置"
            hitSlop={(token("mobile-touch-target") - token("mobile-row-icon")) / 2} onPress={() => p.push({ kind: "me" })}>
            {/* The gear SVG includes a transparent inset. Align its stroke with the content edge. */}
            <Icon name="settings" class="size-full scale-105" />
          </Button>
        </View>
        <GlassTabs titles={titles} selected={tab()} select={tab.set} />
      </View>
    </View>
  </View>;
}

/** The four home tabs retain their lists beneath one shared navigation stack and transport. */
export function MobileShell() {
  const appearance = createAppearance(), settings = createSettings(), plugins = createPlugins();
  const stack = createNavStack<MobileRoute>([{ kind: "root" }]);
  const webUrl = signal(""), backup = backupSettings({ get core() { return plugins.core()!; } });
  const queueOpen = signal(false), mini = signal(false), expanded = signal(false);
  const statusBar = (): StatusBar => ({ foreground: expanded() ? (hexToOklch(token("mobile-player-ink"))[0] > 0.5 ? "light" : "dark") : "auto" });
  const fullPage = () => {
    const top = stack.routes().at(-1);
    return top?.kind === "setting" && top.page === "web";
  };
  const bottom = () => safeArea().bottom + token("mobile-page-inset") + (mini() ? token("mobile-mini-height") + token("mobile-mini-gap") : 0);
  const back = () => stack.pop(), push = (route: MobileRoute) => stack.push(route);
  const context: SettingsContext = {
    get core() { return plugins.core()!; }, settings, plugins, appearance, backup, webUrl, get bottom() { return bottom(); },
    back, open: (page, title, id, source, method) => push({ kind: "setting", page, title, id, source, method }),
  };
  return <View class="flex-1 bg-background"><NavStack state={stack} class="flex-1">{(route, index) => {
    const active = () => index() === stack.routes().length - 1;
    if (route.kind === "setting") return <SettingsScreen {...context} route={route} statusBar={statusBar()} />;
    if (route.kind === "detail") return <PlaceholderPage title={route.title} message="当前来源未提供详情" cover={route.cover} statusBar={statusBar()} bottom={bottom()} back={back} />;
    const title = route.kind === "root" ? "首页" : route.kind === "search" ? "搜索" : route.kind === "me" ? "我的" : route.title;
    return <NavPage title={title} statusBar={statusBar()} headerVisible={false}>
      <If when={!!plugins.core() && !!settings.value()}>
        {() => {
          const core = plugins.core()!;
          switch (route.kind) {
            case "root": return <Home core={core} snapshot={plugins.value()} active={active()} bottom={bottom()} push={push} />;
            case "me": return <MePage {...context} />;
            case "search": return <SearchPage destination={route.destination} queue={() => queueOpen.set(true)} core={core} snapshot={plugins.value()} active={active()} bottomInset={bottom()} back={back} open={card => push(detailRoute(card))} />;
            case "source": return <SourceDetailPage snapshot={plugins.value()} queue={() => queueOpen.set(true)} core={core} reference={route.reference} title={route.title} cover={route.cover} active={active()} bottomInset={bottom()} back={back} open={card => push(detailRoute(card))} />;
            case "category": return <CategoryPage core={core} route={route} bottom={bottom()} back={back} push={push} />;
            case "local": return <LocalDetailPage snapshot={plugins.value()} search={() => push({ kind: "search", destination: route.id })} queue={() => queueOpen.set(true)} core={core} id={route.id} bottom={bottom()} back={back} />;
          }
        }}
      </If>
      <If when={!!plugins.core.error() || !!settings.core.error()}><Text role="alert" class="p-4 text-destructive">{String(plugins.core.error() || settings.core.error())}</Text></If>
    </NavPage>;
  }}</NavStack>
    <If when={!!plugins.core()}><MobileTransport queueOpen={queueOpen} core={plugins.core()!} hideBar={fullPage()} keepAwake={!!settings.value()?.preventScreenSleepOnPlayer} expanded={expanded()} setExpanded={expanded.set} setVisible={mini.set} /></If>
    <ToastOutlet root mobile bottom={bottom()} />
  </View>;
}
