import { createSettings } from "../state/settings";
import { backupSettings } from "../state/backupSettings";
import { MePage } from "./pages/MePage";
import { NavBar, navBarHeight } from "./ui/kit";
import { SettingsScreen } from "./pages/settings";
import type { SettingsContext } from "./pages/settings/context";
import { createAnimatedValue, effect, Image, nativeComponent, platform, Scroll, signal, Text, View } from "nsh";
import { NavPage, NavStack, type StatusBar } from "nsh/base";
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
import { detailRoute, tabs } from "./tabs";
import { GlassTabBar, tabBarClearance } from "./ui/GlassTabBar";

const AwakeView = nativeComponent("haiku.AwakeView", { props: [] });
const items = tabs.map(tab => tab.item);
function MobileTransport(props: { core: Core; hideBar: boolean; keepAwake: boolean; expanded: boolean; setExpanded: (value: boolean) => void; setVisible: (value: boolean) => void }) {
  const player = createMobilePlayback(props.core);
  effect(() => {
    const visible = !!player.current();
    props.setVisible(visible);
    if (!visible) props.setExpanded(false);
  });
  return <>
    <If when={platform.os === "android" && props.keepAwake && player.playing()}><AwakeView class="absolute size-px pointer-events-none" /></If>
    <If when={!props.hideBar}><MiniPlayer player={player} onOpen={() => props.setExpanded(true)} /></If>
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

/** Keeps each tab mounted so its page, scroll position and back stack survive switching. */
export function MobileShell() {
  const appearance = createAppearance(), settings = createSettings();
  const plugins = createPlugins();
  const webUrl = signal("");
  const backup = backupSettings({ get core() { return plugins.core()!; } });
  const selected = signal(0);
  const miniVisible = signal(false);
  const expanded = signal(false);
  const statusBar = (): StatusBar => ({ foreground: expanded() ? "light" : "auto" });
  const fullPage = () => {
    const top = tabs[selected()].stack.routes().at(-1);
    return top?.kind === "setting" && ["web", "logs"].includes(top.page);
  };
  const bottomInset = () => tabBarClearance(miniVisible());
  return <View class="flex-1 bg-background">
    <Each of={tabs}>{(tab, index) =>
      <View class={selected() === index() ? "flex-1" : "hidden"}>
        <NavStack state={tab().stack} class="flex-1">{(route, pageIndex) => {
          const context: SettingsContext = {
            get core() { return plugins.core()!; }, settings, plugins, appearance, backup, webUrl, get bottom() { return bottomInset(); },
            back: () => tab().stack.pop(), open: (page, title, id, source, method) => tab().stack.push({ kind: "setting", page, title, id, source, method }),
          };
          if (route.kind === "setting") return <SettingsScreen {...context} route={route} statusBar={statusBar()} />;
          if (route.kind === "search") return <NavPage statusBar={statusBar()} title="搜索" headerVisible={false}>
            <If when={!!plugins.core()}><SearchPage core={plugins.core()!} snapshot={plugins.value()} bottomInset={bottomInset()}
              active={selected() === index() && pageIndex() === tab().stack.routes().length - 1}
              back={context.back} open={item => tab().stack.push(detailRoute(item))} /></If>
          </NavPage>;
          if (index() === 3) return <NavPage statusBar={statusBar()} title="我的" headerVisible={false}>
            <If when={!!plugins.core() && !!settings.value()}><MePage {...context} /></If>
            <If when={!!plugins.core.error() || !!settings.core.error()}><Text class="p-4 text-destructive">{String(plugins.core.error() || settings.core.error())}</Text></If>
          </NavPage>;
          if (route.kind === "source") return <NavPage statusBar={statusBar()} title={route.title} headerVisible={false}>
            {/* The stack outlives a reload, so a restored detail page can render before the core opens. */}
            <If when={!!plugins.core()}><SourceDetailPage core={plugins.core()!} reference={route.reference} title={route.title} cover={route.cover}
              active={selected() === index() && pageIndex() === tab().stack.routes().length - 1} bottomInset={bottomInset()}
              back={() => tab().stack.pop()} open={item => tab().stack.push(detailRoute(item))} /></If>
          </NavPage>;
          if (route.kind === "detail") return <PlaceholderPage title={route.title} message="详情即将推出" cover={route.cover}
            statusBar={statusBar()} bottom={bottomInset()} back={context.back} />;
          if (index() === 0) return <NavPage statusBar={statusBar()} title="发现" headerVisible={false}>
            <If when={!!plugins.core()}><DiscoverPage core={plugins.core()!} snapshot={plugins.value()}
              onSearch={() => tab().stack.push({ kind: "search" })} bottomInset={bottomInset()}
              active={selected() === index() && tab().stack.routes().length === 1}
              open={item => tab().stack.push(detailRoute(item))} /></If>
            <If when={plugins.core.loading()}><Text class="mt-[env(safe-area-inset-top)] p-(--mobile-page-inset) text-muted-foreground">正在打开音乐库…</Text></If>
            <If when={!!plugins.core.error()}><Text class="mt-[env(safe-area-inset-top)] p-(--mobile-page-inset) text-destructive">{String(plugins.core.error())}</Text></If>
          </NavPage>;
          if (index() === 1) return <NavPage statusBar={statusBar()} title="歌单" headerVisible={false}>
            <If when={!!plugins.core()}><PlaylistsPage core={plugins.core()!} snapshot={plugins.value()} bottomInset={bottomInset()}
              active={selected() === index() && tab().stack.routes().length === 1}
              open={route => tab().stack.push(route)} /></If>
            <If when={!!plugins.core.error()}><Text class="mt-[env(safe-area-inset-top)] p-(--mobile-page-inset) text-destructive">{String(plugins.core.error())}</Text></If>
          </NavPage>;
          return <PlaceholderPage title={tab().item.title} message={tab().item.title + "功能即将推出"} statusBar={statusBar()} bottom={bottomInset()} />;
        }}</NavStack>
      </View>
    }</Each>
    <If when={!fullPage()}><GlassTabBar items={items} selectedIndex={selected()} onChange={({ index }) => selected.set(index)} /></If>
    <If when={!!plugins.core()}><MobileTransport core={plugins.core()!} hideBar={fullPage()} keepAwake={!!settings.value()?.preventScreenSleepOnPlayer} expanded={expanded()} setExpanded={expanded.set} setVisible={miniVisible.set} /></If>
    <ToastOutlet root />
  </View>;
}
