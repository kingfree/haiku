import { cleanup, computed, createAnimatedValue, effect, Image, reduceMotion, safeArea, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import appIcon from "../../../assets/icon/ios.png";
import { ImportPluginSheet } from "./settings/Plugins";
import { isSignedInSource } from "../../state/plugins";
import { aboutInfo } from "../../state/diagnostics";
import { syncSettings } from "../../state/syncSettings";
import { Icon, type IconName } from "../../ui/Icon";
import { modes } from "../../ui/theme";
import { Group, GroupScroll, Row, ScrollBackplate } from "../ui/kit";
import type { SettingsContext, SettingsPage } from "./settings/context";

const singleLine = { numberOfLines: 1, textOverflow: "ellipsis" } as const;

function Identity(p: { name: string; avatar?: string | typeof appIcon; status: string; compact?: boolean }) {
  return <>
    <View class={`${p.compact ? "size-9" : "size-16"} shrink-0 rounded-full overflow-hidden items-center justify-center`}>
      <If when={!!p.avatar} else={<Icon name="user" />}><Image src={p.avatar!} class="size-full" style={{ objectFit: "cover" }} /></If>
    </View>
    <View class={`flex-1 min-w-0 ${p.compact ? "gap-px" : "gap-1"}`}>
      <Text class="font-semibold text-foreground" style={{ ...singleLine, fontSize: p.compact ? 15 : 20 }}>{p.name}</Text>
      <Text class="text-muted-foreground" style={{ ...singleLine, fontSize: p.compact ? 11 : 13 }}>{p.status}</Text>
    </View>
  </>;
}

function timeAgo(minutes: number) {
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`;
  return `${Math.floor(minutes / 1440)} 天前`;
}

/** Shows the same account and sync status in the scrolling header and pinned bar. */
export function MePage(p: SettingsContext) {
  const scroll = createAnimatedValue(0), importing = signal(false);
  const expandedOpacity = scroll.interpolate({ inputRange: [0, 48], outputRange: [1, 0], extrapolate: "clamp" });
  const expandedScale = expandedOpacity.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] });
  const compactOpacity = scroll.interpolate({ inputRange: [40, 80], outputRange: [0, 1], extrapolate: "clamp" });
  const compactOffset = compactOpacity.interpolate({ inputRange: [0, 1], outputRange: [8, 0] });
  const sync = syncSettings(p), version = aboutInfo().version;
  const signedIn = computed(() => {
    const { packages, sources } = p.plugins.value();
    const loginProviders = new Set(packages.filter(pkg => pkg.authMethods.length).map(pkg => pkg.id));
    return new Set(sources.filter(s => isSignedInSource(s, loginProviders.has(s.pluginId))).map(s => s.pluginId));
  });
  const snapshot = () => p.settings.value()!;
  const username = () => sync.value()?.username;
  const name = () => sync.connected() ? username() || "GitHub 账户" : "Haiku";
  const avatar = computed(() => {
    if (!sync.connected()) return appIcon;
    const login = username();
    return login ? `https://github.com/${encodeURIComponent(login)}.png?size=192` : undefined;
  });
  const lastSynced = computed(() => sync.value()?.lastSynced ?? 0);
  const now = signal(Date.now());
  effect(() => {
    if (!lastSynced()) return;
    now.set(Date.now());
    const timer = setInterval(() => now.set(Date.now()), 60_000);
    cleanup(() => clearInterval(timer));
  });
  const status = computed(() => {
    if (!sync.connected() || !sync.gistId()) return "未开启同步";
    const current = sync.status();
    if (!lastSynced() || sync.busy() || current.tone !== "success") return current.title;
    return `已同步 · ${timeAgo(Math.floor((now() - lastSynced()) / 60_000))}`;
  });
  const openSync = () => p.open("sync", "同步与备份");
  function link(page: SettingsPage, icon: IconName, title: string, value: string, first = false) {
    return <Row icon={icon} title={title} value={value} first={first} onPress={() => p.open(page, title)} />;
  }
  return <View class="flex-1 bg-background"><GroupScroll scroll={scroll} top={safeArea().top + 24} bottom={p.bottom}>
      <Button class="mx-1 h-16 flex-row items-center gap-4 active:opacity-60" accessibilityLabel={`${name()}，${status()}，同步与备份`} onPress={openSync}
        style={{ opacity: expandedOpacity, transformOrigin: "left center", transform: reduceMotion() ? undefined : [{ scale: expandedScale }] }}>
        <Identity name={name()} avatar={avatar()} status={status()} />
        <Icon name="right" class="size-4 opacity-60" color="muted-foreground" />
      </Button>
    <Group title="插件" action={<Button class="min-w-11 items-end active:opacity-60" hitSlop={{ top: 15, bottom: 15 }}
      onPress={() => p.open("plugins", "来源与插件")}><Text class="text-xs text-primary">管理</Text></Button>}>
      <View class="p-3 flex-row flex-wrap items-center gap-2">
        <Each of={p.plugins.value().packages} key={pkg => pkg.id}>{pkg =>
          <Button class={`h-8 pl-1 pr-3 rounded-full flex-row items-center gap-1.5 bg-mobile-chip-surface active:opacity-60 ${pkg().enabled ? "" : "opacity-40"}`}
            accessibilityLabel={pkg().name} onPress={() => p.open("plugin", pkg().name, pkg().id)}>
            <View class="size-6 items-center justify-center">
              <If when={!!pkg().logo} else={<Icon name="plug" small />}><Image src={pkg().logo!} class="size-full rounded-full" style={{ objectFit: "cover" }} /></If>
              <If when={signedIn().has(pkg().id)}><View class="absolute bottom-0 right-0 size-2 rounded-full bg-primary border-mobile-chip-surface"
                style={{ borderWidth: 1.5 }} /></If>
            </View>
            <Text class="max-w-[120px] text-foreground" style={{ ...singleLine, fontSize: 13 }}>{pkg().name}</Text>
          </Button>}</Each>
        <If when={!p.plugins.value().packages.length}><Text class="flex-1 text-muted-foreground" style={{ fontSize: 13 }}>还没有插件</Text>
          <Button class="min-w-11 h-11 justify-center items-end active:opacity-60" onPress={() => importing.set(true)}>
            <Text class="text-sm text-primary">导入</Text></Button></If>
      </View>
    </Group>
    <Group title="设置">
      {link("appearance", "palette", "外观", modes.find(m => m.id === p.appearance.mode())!.label, true)}
      {link("playback", "play", "播放", snapshot().audioEffects.enabled ? "均衡器已开启" : "均衡器已关闭")}
      {link("lyrics", "captions", "歌词", snapshot().lyricsAutoSearch ? "自动查找" : "手动查找")}
      {link("download", "download", "下载", `${snapshot().downloadConcurrency} 个并发任务`)}
      {link("storage", "folder", "存储", `${snapshot().mediaCacheMaxBytes / 1024 ** 3} GiB`)}
      {link("sync", "sync", "同步与备份", sync.status().title)}
    </Group><Group title="其他">
      {link("diagnostics", "code", "诊断", snapshot().developerMode ? "开发者模式" : "", true)}
      {link("about", "music", "关于", version)}
    </Group></GroupScroll>
    <View class="absolute inset-x-0 top-0 justify-end pb-2" style={{ height: safeArea().top + 60, pointerEvents: "box-none" }}>
      <ScrollBackplate scroll={scroll} height={safeArea().top + 60} fadeRange={[24, 64]} />
      <Button class="h-11 px-5 flex-row items-center gap-3 active:opacity-60" accessibilityLabel={`${name()}，${status()}，同步与备份`} onPress={openSync}
        style={{ opacity: compactOpacity, transform: reduceMotion() ? undefined : [{ translateY: compactOffset }] }}>
        <Identity compact name={name()} avatar={avatar()} status={status()} />
      </Button>
    </View>
    <ImportPluginSheet state={p.plugins} open={importing()} close={() => importing.set(false)} />
  </View>;
}
