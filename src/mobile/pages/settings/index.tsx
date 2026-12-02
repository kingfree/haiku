import { createAnimatedValue, safeArea, Text, token, View, type AnimatedValue } from "nsh";
import { NavPage, type StatusBar } from "nsh/base";
import { GroupScroll, NavBar, navBarHeight } from "../../ui/kit";
import { Appearance } from "./Appearance";
import { Playback } from "./Playback";
import { Lyrics, Provider } from "./Lyrics";
import { Download, Template } from "./Download";
import { Scrape, Storage } from "./Storage";
import { Account, Export, Sync, Preview } from "./Sync";
import { Plugins, Login, LoginBrowser } from "./Plugins";
import { Plugin } from "./PluginDetail";
import { Diagnostics } from "./Diagnostics";
import { About, Reader } from "./About";
import type { PageProps } from "./context";

function Form(p: PageProps) {
  switch (p.route.page) {
    case "appearance": return <Appearance {...p} />;
    case "playback": return <Playback {...p} />;
    case "provider": return <Provider {...p} />;
    case "download": return <Download {...p} />;
    case "template": return <Template {...p} />;
    case "storage": return <Storage {...p} />;
    case "sync": return <Sync {...p} />;
    case "account": case "bind": return <Account {...p} />;
    case "export": return <Export {...p} />;
    case "preview": return <Preview {...p} />;
    case "login": return <Login {...p} />;
    case "about": return <About {...p} />;
  }
}

function Body(p: PageProps & { scroll: AnimatedValue }) {
  switch (p.route.page) {
    case "lyrics": return <Lyrics {...p} />;
    case "scrape": return <Scrape {...p} />;
    case "plugins": return <Plugins {...p} />;
    case "plugin": return <Plugin {...p} />;
    case "diagnostics": case "logs": return <Diagnostics {...p} />;
    case "license": case "notices": return <Reader {...p} />;
    case "web": return <View class="flex-1" style={{ paddingTop: navBarHeight(), paddingBottom: safeArea().bottom }}><LoginBrowser {...p} /></View>;
    default: return <GroupScroll bottom={p.bottom} scroll={p.scroll} top={navBarHeight() + token("mobile-settings-top")}>
      <Form {...p} /><If when={!!p.settings.error() || p.route.page === "login" && !!p.plugins.error()}>
        <Text class="text-destructive">{p.settings.error() || p.plugins.error()}</Text></If></GroupScroll>;
  }
}

/** Restored routes wait for their shared mirrors before mounting editable drafts. */
export function SettingsScreen(p: PageProps & { statusBar: StatusBar }) {
  const scroll = createAnimatedValue(0);
  const ready = () => !!p.plugins.core() && !!p.settings.value();
  return <NavPage title={p.route.title} statusBar={p.statusBar} headerVisible={false}><View class="flex-1 bg-background">
    <If when={ready()}><Body {...p} scroll={scroll} /></If>
    <If when={!ready() || (p.route.page !== "plugin" && p.route.page !== "plugins")}><NavBar title={p.route.title} scroll={scroll} back={p.back} /></If>
  </View></NavPage>;
}
