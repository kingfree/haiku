import { cleanup, computed, createAnimatedValue, effect, Image, signal, Text, token, View, windowSize, type JSX } from "nsh";
import { Button } from "nsh/base";
import { audioPresets } from "../../state/audioSettings";
import { cacheSettings } from "../../state/cacheSettings";
import { aboutInfo } from "../../state/diagnostics";
import { pluginConnectionGroups, type PluginDescriptor } from "../../state/plugins";
import { syncSettings } from "../../state/syncSettings";
import { focus } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { brands, modes } from "../../ui/theme";
import { Group, GroupScroll, NavBar, navBarHeight, Row } from "../ui/kit";
import { homeContentInset, homeScrollThrottle, type HomeScroll } from "../ui/homeScroll";
import type { SettingsContext } from "./settings/context";

const singleLine = { numberOfLines: 1, textOverflow: "ellipsis" } as const;
const EMBLEM_SIZE = 38;
const EMBLEM_GAP = 8;
const qualityLabels: Record<string, string> = {
  standard: "标准",
  high: "高品质",
  lossless: "无损",
  hires: "高解析",
};

function timeAgo(minutes: number) {
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`;
  return `${Math.floor(minutes / 1440)} 天前`;
}

function formatCacheBytes(bytes: number) {
  if (bytes <= 0) return "0 MiB";
  const mib = bytes / 1024 ** 2;
  if (mib >= 1024) return `${(mib / 1024).toFixed(2)} GiB`;
  return `${mib >= 100 ? mib.toFixed(0) : mib.toFixed(1)} MiB`;
}

type EmblemEntry = { pkg: PluginDescriptor; disabled: boolean };

function SourcesHub(p: {
  connected: number;
  total: number;
  emblems: EmblemEntry[];
  onPress: () => void;
}) {
  const subtitle = () => {
    if (!p.total) return "导入音源插件，连接你的曲库与歌单";
    if (!p.connected) return `共 ${p.total} 个插件 · 尚未连接`;
    return `${p.connected} 个已连接 · 共 ${p.total} 个插件`;
  };
  const maxSlots = () => {
    const inner = Math.max(220, windowSize().width - token("mobile-group-inset") * 2 - 32);
    return Math.max(4, Math.floor((inner + EMBLEM_GAP) / (EMBLEM_SIZE + EMBLEM_GAP)));
  };
  const visible = () => {
    const slots = maxSlots();
    if (p.emblems.length <= slots) return p.emblems;
    return p.emblems.slice(0, slots - 1);
  };
  const overflow = () => Math.max(0, p.emblems.length - visible().length);

  return <Button accessibilityLabel={`来源与插件，${subtitle()}`} onPress={p.onPress}
    class={`rounded-(--mobile-group-radius) bg-mobile-group-surface p-4 gap-3.5 active:opacity-60 ${focus}`}>
    <View class="flex-row items-center gap-3">
      <View class="flex-1 min-w-0 gap-0.5">
        <Text class="text-base font-semibold text-foreground" style={singleLine}>来源与插件</Text>
        <Text class="text-xs text-muted-foreground" style={{ ...singleLine, fontVariant: ["tabular-nums"] }}>{subtitle()}</Text>
      </View>
      <View style={{ marginRight: -token("mobile-row-chevron") * 8.25 / 24 }}>
        <Icon name="right" class="size-(--mobile-row-chevron) opacity-60" color="muted-foreground" />
      </View>
    </View>
    <If when={p.total > 0} else={
      <View class="self-start h-8 px-3 rounded-full bg-primary-soft flex-row items-center gap-1.5">
        <Icon name="plus" class="size-3.5" color="primary-soft-foreground" />
        <Text class="text-xs font-medium text-primary-soft-foreground">导入音源插件</Text>
      </View>
    }>
      <View class="flex-row items-center gap-2">
        <Each of={visible()} key={item => item.pkg.id}>{item =>
          <View class={`rounded-(--radius-panel) overflow-hidden bg-mobile-chip-surface border border-border items-center justify-center ${item().disabled ? "opacity-40" : ""}`}
            style={{ width: EMBLEM_SIZE, height: EMBLEM_SIZE }}>
            <If when={!!item().pkg.logo} else={<Icon name="plug" small color="muted-foreground" />}>
              <Image src={item().pkg.logo!} class="size-full" style={{ objectFit: "cover" }} />
            </If>
          </View>
        }</Each>
        <If when={overflow() > 0}>
          <View class="px-2 rounded-(--radius-panel) bg-mobile-chip-surface items-center justify-center"
            style={{ minWidth: EMBLEM_SIZE, height: EMBLEM_SIZE }}>
            <Text class="text-xs font-medium text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>+{overflow()}</Text>
          </View>
        </If>
      </View>
    </If>
  </Button>;
}

function PreferenceTile(p: {
  icon: IconName;
  title: string;
  value: string;
  indicator?: JSX.Element;
  onPress: () => void;
}) {
  return <Button accessibilityLabel={`${p.title}，${p.value}`} onPress={p.onPress}
    class={`flex-1 min-w-0 rounded-(--mobile-group-radius) bg-mobile-group-surface p-4 justify-between gap-3.5 active:opacity-60 ${focus}`}>
    <View class="flex-row items-center justify-between">
      <View class="size-8 rounded-(--radius-panel) bg-mobile-chip-surface items-center justify-center">
        <Icon name={p.icon} small class="size-4 opacity-80" />
      </View>
      {p.indicator}
    </View>
    <View class="gap-0.5">
      <Text class="text-sm font-semibold text-foreground" style={singleLine}>{p.title}</Text>
      <Text class="text-xs text-muted-foreground" style={{ ...singleLine, fontVariant: ["tabular-nums"] }}>{p.value}</Text>
    </View>
  </Button>;
}

/** Personal hub centering Haiku's live music sources, sound/appearance preferences and unified sync/storage status. */
export function MePage(p: SettingsContext & { homeScroll?: HomeScroll; active?: boolean }) {
  const sync = syncSettings(p);
  const cache = cacheSettings();
  const localScroll = createAnimatedValue(0);
  const scroll = () => p.homeScroll?.y ?? localScroll;
  const snapshot = () => p.settings.value()!;
  const version = aboutInfo().version;

  // Refresh measured cache footprint when returning from sub-pages like Storage.
  let wasActive = p.active ?? true;
  effect(() => {
    const isActive = p.active ?? true;
    if (isActive && !wasActive) cache.usage.refetch();
    wasActive = isActive;
  });

  const username = () => sync.value()?.username;
  const avatar = computed(() => {
    if (!sync.connected()) return undefined;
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
  const syncSummary = computed(() => {
    if (!sync.connected()) return "未开启";
    if (!sync.gistId()) return "待绑定";
    const current = sync.status();
    if (!lastSynced() || sync.busy() || current.tone !== "success") return current.title;
    return timeAgo(Math.floor((now() - lastSynced()) / 60_000));
  });

  const sourceGroups = computed(() => pluginConnectionGroups(p.plugins.value()));
  const sourceTotal = computed(() => sourceGroups().reduce((sum, g) => sum + g.items.length, 0));
  const connectedCount = computed(() => sourceGroups()[0]?.items.length ?? 0);
  const emblems = computed<EmblemEntry[]>(() => {
    const [connected, pending, disabled] = sourceGroups();
    return [
      ...connected.items.map(i => ({ pkg: i.pkg, disabled: false })),
      ...pending.items.map(i => ({ pkg: i.pkg, disabled: false })),
      ...disabled.items.map(i => ({ pkg: i.pkg, disabled: true })),
    ];
  });

  const appearanceValue = () => {
    const modeLabel = modes.find(m => m.id === p.appearance.mode())!.label;
    const brandLabel = brands.find(([id]) => id === p.appearance.brand())?.[1];
    return brandLabel ? `${modeLabel} · ${brandLabel}` : modeLabel;
  };

  const playbackValue = () => {
    const fx = snapshot().audioEffects;
    if (fx.enabled) {
      const preset = [...audioPresets, ...fx.customPresets].find(item => item.id === fx.presetId);
      return preset ? `均衡器 · ${preset.name}` : "均衡器已开";
    }
    if (snapshot().volumeNormalization) return "响度均衡";
    return "原声直出";
  };

  const downloadValue = () => {
    const quality = qualityLabels[snapshot().downloadQuality] ?? snapshot().downloadQuality;
    return `${quality} · ${snapshot().downloadConcurrency} 并发`;
  };

  const storageValue = () => {
    if (!snapshot().mediaCacheEnabled) return "已关闭";
    const usage = cache.usage();
    return usage ? formatCacheBytes(usage.usedBytes) : "媒体缓存";
  };

  const openSync = () => p.open("sync", "同步与备份");

  return <View class="flex-1 bg-background">
    <GroupScroll scroll={scroll()} scrollRef={p.homeScroll?.bindScroll} onScroll={p.homeScroll?.onScroll}
      scrollEventThrottle={p.homeScroll ? homeScrollThrottle : undefined}
      top={p.homeScroll ? homeContentInset() + 4 : navBarHeight() + token("mobile-settings-top")} bottom={p.bottom}>
      <SourcesHub connected={connectedCount()} total={sourceTotal()} emblems={emblems()}
        onPress={() => p.open("plugins", "来源与插件")} />
      <Group bare title="设置">
        <View class="gap-2.5">
          <View class="flex-row gap-2.5">
            <PreferenceTile icon="palette" title="外观" value={appearanceValue()}
              indicator={<View class="size-5 rounded-full border items-center justify-center"
                style={{ borderColor: token(`brand-${p.appearance.brand()}`) }}>
                <View class="size-3 rounded-full" style={{ backgroundColor: token(`brand-${p.appearance.brand()}`) }} />
              </View>}
              onPress={() => p.open("appearance", "外观")} />
            <PreferenceTile icon="play" title="播放" value={playbackValue()}
              onPress={() => p.open("playback", "播放")} />
          </View>
          <View class="flex-row gap-2.5">
            <PreferenceTile icon="captions" title="歌词" value={snapshot().lyricsAutoSearch ? "自动查找" : "手动查找"}
              onPress={() => p.open("lyrics", "歌词")} />
            <PreferenceTile icon="download" title="下载" value={downloadValue()}
              onPress={() => p.open("download", "下载")} />
          </View>
        </View>
      </Group>
      <Group title="数据与同步">
        <Row first icon={sync.connected() ? undefined : "sync"} logo={avatar()} fallbackIcon={sync.connected() ? "user" : undefined}
          title="同步与备份" note={sync.connected() ? (username() ? `GitHub · ${username()}` : "GitHub 已连接") : undefined}
          value={syncSummary()} onPress={openSync} />
        <Row icon="folder" title="存储" value={storageValue()} onPress={() => p.open("storage", "存储")} />
      </Group>
      <Group title="应用">
        <Row first icon="code" title="诊断" onPress={() => p.open("diagnostics", "诊断")} />
        <Row icon="music" title="关于" value={`v${version}`} onPress={() => p.open("about", "关于")} />
      </Group>
    </GroupScroll>
    <If when={!p.homeScroll}><NavBar title="我的" scroll={scroll()} back={p.back} /></If>
  </View>;
}
