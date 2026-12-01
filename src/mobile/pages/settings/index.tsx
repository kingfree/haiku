import { createAnimatedValue, safeArea, signal, Text, View } from "nsh";
import { NavPage, type StatusBar } from "nsh/base";
import { GroupScroll, NavBar, navBarHeight } from "../../ui/kit";
import { Appearance } from "./Appearance";
import { Playback } from "./Playback";
import { Lyrics, Provider } from "./Lyrics";
import { Download, Template } from "./Download";
import { Storage } from "./Storage";
import { Sync, Preview } from "./Sync";
import { Plugins, Login, LoginBrowser } from "./Plugins";
import { Plugin } from "./PluginDetail";
import { Diagnostics, Logs } from "./Diagnostics";
import { About } from "./About";
import type { PageProps } from "./context";

function Body(p: PageProps & { importing: boolean; close: () => void }) {
  switch (p.route.page) {
    case "appearance": return <Appearance {...p} />;
    case "playback": return <Playback {...p} />;
    case "lyrics": return <Lyrics {...p} />;
    case "provider": return <Provider {...p} />;
    case "download": return <Download {...p} />;
    case "template": return <Template {...p} />;
    case "storage": return <Storage {...p} />;
    case "sync": return <Sync {...p} />;
    case "preview": return <Preview {...p} />;
    case "plugins": return <Plugins {...p} />;
    case "login": return <Login {...p} />;
    case "diagnostics": return <Diagnostics {...p} />;
    case "about": case "license": case "notices": return <About {...p} />;
  }
  return null;
}

/** Restored routes wait for their shared mirrors before mounting editable drafts. */
export function SettingsScreen(p: PageProps & { statusBar: StatusBar }) {
  const importing = signal(false), scroll = createAnimatedValue(0);
  return <NavPage title={p.route.title} statusBar={p.statusBar} headerVisible={false}><View class="flex-1 bg-background">
    <If when={!!p.plugins.core() && !!p.settings.value()}>
      <If when={p.route.page === "plugin"}><Plugin {...p} /></If>
      <If when={p.route.page === "logs"}><Logs {...p} scroll={scroll} /></If>
      <If when={p.route.page === "web"}><View class="flex-1" style={{ paddingTop: navBarHeight(), paddingBottom: safeArea().bottom }}><LoginBrowser {...p} /></View></If>
      <If when={p.route.page !== "plugin" && p.route.page !== "logs" && p.route.page !== "web"}><GroupScroll bottom={p.bottom} scroll={scroll} top={navBarHeight() + 16}>
        <Body {...p} importing={importing()} close={() => importing.set(false)} />
        <If when={!!p.settings.error() || !!p.plugins.error() && ["plugins","login"].includes(p.route.page)}>
          <Text class="text-destructive">{p.settings.error() || p.plugins.error()}</Text></If>
      </GroupScroll></If></If>
    <If when={p.route.page !== "plugin" || !p.plugins.core() || !p.settings.value()}><NavBar title={p.route.title} scroll={scroll} back={p.back} action={p.route.page === "plugins" ? "导入" : undefined} onAction={() => importing.set(true)} /></If></View>
  </NavPage>;
}
