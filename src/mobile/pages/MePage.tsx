import { cleanup, computed, createAnimatedValue, effect, Image, signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import appIcon from "../../../assets/app-icons/vinyl-thumb@2x.png";
import { sourcePackages } from "../../state/plugins";
import { syncSettings } from "../../state/syncSettings";
import { Icon } from "../../ui/Icon";
import { modes } from "../../ui/theme";
import { NavBar, navBarHeight, Group, GroupScroll, Row, Tile } from "../ui/kit";
import { homeContentInset, homeScrollThrottle, type HomeScroll } from "../ui/homeScroll";
import type { SettingsContext } from "./settings/context";

function timeAgo(minutes: number) {
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`;
  return `${Math.floor(minutes / 1440)} 天前`;
}

/** Account and category summaries follow their respective Core mirrors. */
export function MePage(p: SettingsContext & { homeScroll?: HomeScroll }) {
  const sync = syncSettings(p), localScroll = createAnimatedValue(0);
  const scroll = () => p.homeScroll?.y ?? localScroll;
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
  const packages = () => sourcePackages(p.plugins.value());
  return <View class="flex-1 bg-background"><GroupScroll scroll={scroll()} scrollRef={p.homeScroll?.bindScroll} onScroll={p.homeScroll?.onScroll}
    scrollEventThrottle={p.homeScroll ? homeScrollThrottle : undefined}
    top={p.homeScroll ? homeContentInset() + 8 : navBarHeight() + token("mobile-settings-head")} bottom={p.bottom}>
    <Button class="mx-1.5 flex-row items-center gap-3.5 active:opacity-60" accessibilityLabel={name() + "，" + status()} onPress={openSync}>
      <View class="size-(--mobile-identity-size) items-center justify-center">
        <If when={!!avatar()} else={<Icon name="user" />}><Image src={avatar()!} class={sync.connected() ? "size-full rounded-full" : "size-full"} /></If>
      </View>
      <View class="flex-1 gap-1"><Text class="text-2xl font-semibold text-foreground">{name()}</Text>
        <Text class="text-xs text-muted-foreground">{status()}</Text></View><Icon name="right" small color="muted-foreground" />
    </Button>
    <Group bare title="设置"><View class="gap-2"><View class="flex-row gap-2">
      <Tile icon="palette" title="外观" value={modes.find(m => m.id === p.appearance.mode())!.label} onPress={() => p.open("appearance", "外观")} />
      <Tile icon="play" title="播放" value={snapshot().audioEffects.enabled ? "均衡器已开启" : "均衡器已关闭"} onPress={() => p.open("playback", "播放")} />
    </View><View class="flex-row gap-2">
      <Tile icon="captions" title="歌词" value={snapshot().lyricsAutoSearch ? "自动查找" : "手动查找"} onPress={() => p.open("lyrics", "歌词")} />
      <Tile icon="download" title="下载" value={snapshot().downloadConcurrency + " 个并发任务"} onPress={() => p.open("download", "下载")} />
    </View></View></Group>
    <Group title="资料与来源">
      <Row first icon="plug" title="来源与插件" value={packages().length ? packages().length + " 个插件" : "还没有插件"} onPress={() => p.open("plugins", "来源与插件")} />
      <Row icon="folder" title="存储" value="媒体缓存" onPress={() => p.open("storage", "存储")} />
      <Row icon="sync" title="同步与备份" value={status()} onPress={openSync} />
    </Group><Group title="应用">
      <Row first icon="code" title="诊断" onPress={() => p.open("diagnostics", "诊断")} />
      <Row icon="music" title="关于" value="Haiku" onPress={() => p.open("about", "关于")} />
    </Group></GroupScroll><If when={!p.homeScroll}><NavBar title="我的" scroll={scroll()} back={p.back} /></If></View>;
}
