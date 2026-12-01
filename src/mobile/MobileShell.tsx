import { Image, Scroll, signal, Text, View } from "nsh";
import { NavPage, NavStack } from "nsh/base";
import { createPlugins } from "../state/plugins";
import { createAppearance } from "../ui/theme";
import { DiscoverPage } from "./pages/DiscoverPage";
import { tabs } from "./tabs";
import { GlassTabBar, tabBarClearance } from "./ui/GlassTabBar";

const items = tabs.map(tab => tab.item);

/** Keeps each tab mounted so its page, scroll position and back stack survive switching. */
export function MobileShell() {
  createAppearance();
  const plugins = createPlugins();
  const selected = signal(0);
  return <View class="flex-1 bg-background" style={{ paddingTop: "env(safe-area-inset-top)" }}>
    <Each of={tabs}>{(tab, index) =>
      <View class={selected() === index() ? "flex-1" : "hidden"}>
        <NavStack state={tab().stack} class="flex-1">{route => {
          if (route.kind === "detail") return <NavPage title={route.title}>
            <Scroll class="flex-1 bg-background" contentClass="p-(--mobile-page-inset) gap-(--mobile-card-gap)"
              contentStyle={{ paddingBottom: tabBarClearance() }}>
              <If when={!!route.cover}><Image src={route.cover!} class="w-full aspect-square rounded-(--radius-panel)"
                style={{ objectFit: "cover" }} /></If>
              <Text class="text-muted-foreground">详情即将推出</Text>
            </Scroll>
          </NavPage>;
          if (index() === 0) return <NavPage title="发现" headerVisible={false}>
            <If when={!!plugins.core()}><DiscoverPage core={plugins.core()!} snapshot={plugins.value()}
              onSearch={() => selected.set(1)}
              active={selected() === index() && tab().stack.routes().length === 1}
              open={item => tab().stack.push({ kind: "detail", title: item.title, cover: item.cover })} /></If>
            <If when={plugins.core.loading()}><Text class="p-(--mobile-page-inset) text-muted-foreground">正在打开音乐库…</Text></If>
            <If when={!!plugins.core.error()}><Text class="p-(--mobile-page-inset) text-destructive">{String(plugins.core.error())}</Text></If>
          </NavPage>;
          return <NavPage title={tab().item.title}>
            <Scroll class="flex-1 bg-background" contentClass="p-(--mobile-page-inset)"
              contentStyle={{ paddingBottom: tabBarClearance() }}>
              <Text class="text-muted-foreground">{tab().item.title}功能即将推出</Text>
            </Scroll>
          </NavPage>;
        }}</NavStack>
      </View>
    }</Each>
    <GlassTabBar items={items} selectedIndex={selected()} onChange={({ index }) => selected.set(index)} />
  </View>;
}
