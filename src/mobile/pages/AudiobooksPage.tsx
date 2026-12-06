import { colorScheme, computed, effect, Image, List, pixelRatio, safeArea, signal, Text, token, View } from "nsh";
import { Button as Pressable } from "nsh/base";
import { Haptics } from "nsh/mobile";
import type { Core } from "haiku/native";
import {
  chapterFraction, formatAudiobookTime, mirrorAudiobooks, resumeAudiobook,
  type AudiobookEntry,
} from "../../state/audiobooks";
import { trackKey, usePlaybackHead } from "../../state/playback";
import { sourceIdentity, type PluginSnapshot } from "../../state/plugins";
import { errorMessage, toast } from "../../state/toasts";
import { focus } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { playlistAccent } from "../../ui/theme";
import { hexToOklch, oklch } from "../../ui/theme/palette";
import type { MobileRoute } from "../tabs";
import { homeContentInset, homeScrollThrottle, type HomeScroll } from "../ui/homeScroll";
import { Sheet } from "../ui/kit";
import { coverElevation, ShelfCover } from "../ui/ShelfCover";

const singleLine = { numberOfLines: 1, textOverflow: "ellipsis" } as const;

function withAlpha(hex: string, alpha: number) {
  const base = hex.length >= 7 ? hex.slice(0, 7) : hex;
  return base + Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, "0");
}

function skyPalette(accentHex: string | undefined, dark: boolean) {
  const [, c, h] = accentHex ? hexToOklch(accentHex) : [0.5, 0, 52];
  const plain = c < 0.02;
  const chroma = plain ? 0 : Math.min(c * 0.6, 0.085);
  const bg = token("background");
  // Keep the cover vivid edge-to-edge under a light top cinema scrim for white tab text,
  // then dissolve smoothly into the page background behind the hero title and progress bar.
  const topVeil = "linear-gradient(to bottom, #0000006b 0%, #0000002e 54%, #00000000 100%)";
  const bottomFade = `linear-gradient(to bottom, ${withAlpha(bg, 0)} 0%, ${withAlpha(bg, 0.78)} 28%, ${withAlpha(bg, 0.96)} 56%, ${bg} 86%)`;
  const wash = plain
    ? null
    : dark
      ? `linear-gradient(to bottom, ${oklch(0.26, chroma, h, 0.20)} 0%, ${oklch(0.20, chroma * 0.5, h, 0.10)} 60%, #00000000 100%)`
      : `linear-gradient(to bottom, ${oklch(0.92, chroma, h, 0.18)} 0%, ${oklch(0.96, chroma * 0.45, h, 0.08)} 60%, #00000000 100%)`;

  if (dark) {
    return {
      topVeil,
      bottomFade,
      wash,
      kicker: plain ? token("foreground") : oklch(0.90, Math.min(c * 0.55, 0.09), h),
      ink: plain ? token("primary-soft-foreground") : oklch(0.84, Math.min(c * 0.78, 0.12), h),
      btnBg: plain ? token("primary-soft") : oklch(0.74, Math.min(c * 0.72, 0.11), h, 0.22),
      rail: plain ? token("border") : oklch(0.80, Math.min(c * 0.55, 0.08), h, 0.20),
      fill: plain ? token("primary") : oklch(0.74, Math.min(c * 0.82, 0.13), h),
      onFill: "#12100f",
    };
  }
  return {
    topVeil,
    bottomFade,
    wash,
    kicker: plain ? token("foreground") : oklch(0.28, Math.min(c * 0.72, 0.09), h),
    ink: plain ? token("primary-soft-foreground") : oklch(0.40, Math.min(c * 0.85, 0.13), h),
    btnBg: plain ? token("primary-soft") : oklch(0.55, Math.min(c * 0.75, 0.11), h, 0.15),
    rail: plain ? token("border") : oklch(0.46, Math.min(c * 0.65, 0.09), h, 0.16),
    fill: plain ? token("primary") : oklch(0.50, Math.min(c * 0.90, 0.14), h),
    onFill: "#ffffff",
  };
}

function SourceBadge(p: { title: string; logo?: string; suffix?: string }) {
  return <View class="flex-row items-center gap-1.5 min-w-0">
    <If when={!!p.logo}>
      <Image src={p.logo!} class="size-3.5 shrink-0 rounded-full" style={{ objectFit: "cover" }} />
    </If>
    <Text class="text-[11px] text-muted-foreground min-w-0 shrink" style={{ ...singleLine, fontVariant: ["tabular-nums"] }}>
      {p.suffix ? `${p.title} · ${p.suffix}` : p.title}
    </Text>
  </View>;
}

function SheetCommand(p: { title: string; icon: IconName; destructive?: boolean; chevron?: boolean; onPress: () => void }) {
  const fg = () => p.destructive ? token("destructive") : token("foreground");
  const chipBg = () => p.destructive ? token("destructive").slice(0, 7) + "1a" : token("mobile-chip-surface");
  return <Pressable accessibilityLabel={p.title} onPress={p.onPress}
    class={`min-h-[52px] px-3.5 flex-row items-center gap-3 active:opacity-60 ${focus}`}>
    <View class="size-8 shrink-0 rounded-[10px] items-center justify-center" style={{ backgroundColor: chipBg() }}>
      <Icon name={p.icon} class="size-4" tint={fg()} />
    </View>
    <Text class="flex-1 text-[15px] font-medium" style={{ color: fg(), ...singleLine }}>{p.title}</Text>
    <If when={!!p.chevron}><Icon name="right" class="size-3.5 opacity-55" color="muted-foreground" /></If>
  </Pressable>;
}

function AudiobookSpotlight(p: {
  book: AudiobookEntry;
  source: { title: string; logo?: string };
  palette: ReturnType<typeof skyPalette>;
  playing: boolean;
  busy: boolean;
  onResume: () => void;
  onOpen: () => void;
  onMore: () => void;
}) {
  const progress = () => p.book.progress!;
  const duration = () => progress().duration ?? 0;
  const ratio = () => chapterFraction(progress());
  const kickerText = () => {
    const idx = progress().trackIndex;
    const total = p.book.trackCount;
    const ep = idx != null && total ? `第 ${idx + 1} / ${total} 集` : idx != null ? `第 ${idx + 1} 集` : total ? `共 ${total} 集` : "";
    return [p.source.title, ep].filter(Boolean).join(" · ");
  };
  const timeText = () => duration() > 0
    ? `${formatAudiobookTime(progress().position)} / ${formatAudiobookTime(duration())}`
    : `已听 ${formatAudiobookTime(progress().position)}`;

  return <View class="px-(--mobile-page-inset) pt-[78px] pb-5 gap-2.5">
    <View class="flex-row items-end justify-between gap-3.5">
      <View role="button" focusable accessibilityLabel={`打开有声书 ${p.book.title}，长按管理`}
        onPress={p.onOpen} onLongPress={() => { Haptics.impact("medium"); p.onMore(); }}
        class={`flex-1 min-w-0 gap-1 active:opacity-70 ${focus}`}>
        <View class="flex-row items-center gap-1.5 min-w-0">
          <If when={!!p.source.logo}>
            <Image src={p.source.logo!} class="size-3 shrink-0 rounded-full" style={{ objectFit: "cover" }} />
          </If>
          <Text class="flex-1 min-w-0 font-semibold"
            style={{ ...singleLine, fontSize: 11.5, lineHeight: 15, color: p.palette.kicker, fontVariant: ["tabular-nums"] }}>
            {kickerText()}
          </Text>
        </View>
        <Text class="font-bold text-foreground" style={{ ...singleLine, fontSize: 19, lineHeight: 24 }}>
          {p.book.title}
        </Text>
        <Text class="text-muted-foreground" style={{ ...singleLine, fontSize: 12.5, lineHeight: 17 }}>
          {progress().track.title}
        </Text>
      </View>

      <Pressable accessibilityLabel={p.playing ? `暂停 ${p.book.title}` : `继续播放 ${p.book.title}`}
        disabled={p.busy} hitSlop={6} onPress={() => { Haptics.impact("light"); p.onResume(); }}
        class={`size-[38px] shrink-0 rounded-full items-center justify-center active:opacity-70 disabled:opacity-40 ${focus}`}
        style={{ backgroundColor: p.playing ? p.palette.btnBg : p.palette.fill }}>
        <Icon name={p.playing ? "pause" : "play"} class="size-3.5" tint={p.playing ? p.palette.ink : p.palette.onFill} />
      </Pressable>
    </View>

    <View class="flex-row items-center gap-2.5">
      <If when={duration() > 0}>
        <View class="flex-1 h-[3px] rounded-full overflow-hidden" style={{ backgroundColor: p.palette.rail }}>
          <View class="h-full rounded-full" style={{ width: `${Math.max(4, Math.round(ratio() * 100))}%`, backgroundColor: p.palette.fill }} />
        </View>
      </If>
      <Text class="text-muted-foreground shrink-0" style={{ fontSize: 11, lineHeight: 14, fontVariant: ["tabular-nums"] }}>
        {timeText()}
      </Text>
    </View>
  </View>;
}

/** Cross-plugin audiobook shelf with a full-bleed dissolved cover sky and quiet frameless rows. */
export function AudiobooksPage(p: {
  scroll: HomeScroll;
  core: Core;
  snapshot: PluginSnapshot;
  active: boolean;
  bottomInset: number;
  onSky?: (active: boolean) => void;
  open: (route: MobileRoute) => void;
}) {
  const store = mirrorAudiobooks(p.core);
  const head = usePlaybackHead(p.core);
  const busyRef = signal<string | null>(null);
  const menuBook = signal<AudiobookEntry | undefined>(undefined);
  const shownBook = signal<AudiobookEntry | undefined>(undefined);
  effect(() => { const current = menuBook(); if (current) shownBook.set(current); });

  const spotlight = computed(() => {
    let latest: AudiobookEntry | undefined;
    for (const item of store.items()) {
      if (!item.progress) continue;
      if (!latest || item.progress.updatedAt > latest.progress!.updatedAt) latest = item;
    }
    return latest;
  });
  const shelfItems = computed(() => {
    const hero = spotlight();
    return hero ? store.items().filter(b => b.reference !== hero.reference) : store.items();
  });

  const spotlightCover = () => {
    const hero = spotlight();
    return (hero?.cover ?? hero?.progress?.track.cover) || undefined;
  };
  effect(() => { p.onSky?.(!!spotlight() && !!spotlightCover()); });
  const spotlightAccent = playlistAccent(
    p.core,
    spotlightCover,
    () => spotlight()?.sourceId,
    "all",
  );
  const dark = () => colorScheme() === "dark";
  const heroPalette = computed(() => skyPalette(spotlightAccent()?.primary, dark()));
  const skyOpacity = computed(() => p.scroll.y.interpolate({
    inputRange: [0, 180],
    outputRange: [1, 0],
    extrapolate: "clamp",
  }));

  function isBookPlaying(book: AudiobookEntry) {
    const h = head();
    if (!h.playing || !h.key || !book.progress?.track) return false;
    return h.key === trackKey(book.progress.track);
  }

  function openDetail(book: AudiobookEntry) {
    p.open({ kind: "source", reference: book.reference, title: book.title, cover: book.cover });
  }

  async function resume(book: AudiobookEntry) {
    if (busyRef()) return;
    const h = head();
    if (book.progress?.track && h.key === trackKey(book.progress.track)) {
      await p.core.player.toggle();
      return;
    }
    busyRef.set(book.reference);
    try {
      await resumeAudiobook(p.core, book);
    } catch (e) {
      toast.show({ title: "播放失败", description: errorMessage(e), tone: "error" });
    } finally {
      busyRef.set(null);
    }
  }

  const activeMenuBook = () => menuBook() ?? shownBook();
  const closeMenu = () => menuBook.set(undefined);
  const menuDetent = computed(() => {
    const b = activeMenuBook();
    const rows = (b && !isBookPlaying(b) ? 1 : 0) + 1 + (b?.progress ? 1 : 0);
    return { height: 188 + rows * 52 + safeArea().bottom };
  });

  return <View class="flex-1 bg-background">
    <If when={!!spotlight()}>
      <View class="absolute inset-x-0 top-0 overflow-hidden pointer-events-none"
        style={{ height: homeContentInset() + 228, opacity: skyOpacity() }}>
        <If when={!!spotlightCover()}>
          <View class="absolute inset-0" style={{ opacity: dark() ? 0.86 : 0.92 }}>
            <ShelfCover src={spotlightCover()} class="size-full" />
          </View>
        </If>
        <If when={!!heroPalette().wash}>
          <View class="absolute inset-0" style={{ backgroundImage: heroPalette().wash! }} />
        </If>
        <View class="absolute inset-x-0 top-0" style={{ height: homeContentInset() + 28, backgroundImage: heroPalette().topVeil }} />
        <View class="absolute inset-x-0 bottom-0" style={{ height: 186, backgroundImage: heroPalette().bottomFade }} />
      </View>
    </If>
    <List ref={p.scroll.bindList} scrollValue={p.scroll.y} onScroll={p.scroll.onScroll}
      scrollEventThrottle={homeScrollThrottle} class="flex-1"
      each={shelfItems()} keyExtractor={b => b.reference} estimatedItemSize={74}
      contentStyle={{ paddingTop: homeContentInset(), paddingBottom: p.bottomInset }}
      header={<View>
        <If when={!!spotlight()}>
          {() => {
            const book = () => spotlight()!;
            const source = computed(() => sourceIdentity(p.snapshot, book().sourceId));
            return <AudiobookSpotlight book={book()} source={source()} palette={heroPalette()}
              playing={isBookPlaying(book())} busy={busyRef() === book().reference}
              onResume={() => void resume(book())} onOpen={() => openDetail(book())} onMore={() => menuBook.set(book())} />;
          }}
        </If>
        <If when={shelfItems().length > 0}>
          <View class="mx-(--mobile-page-inset) mt-0.5 mb-1.5 flex-row items-center justify-between">
            <Text role="header" class="text-[13px] font-medium text-muted-foreground">
              {spotlight() ? "更多有声书" : "全部有声书"}
            </Text>
            <Text class="text-xs text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              共 {store.items().length} 本
            </Text>
          </View>
        </If>
        <If when={!store.items().length}>
          <View class="mx-(--mobile-page-inset) mt-24 items-center gap-3">
            <View class="size-14 rounded-2xl bg-mobile-group-surface items-center justify-center"
              style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
              <Icon name="bookmark" class="size-6 opacity-70" color="muted-foreground" />
            </View>
            <View class="items-center gap-1.5">
              <Text class="text-[15px] font-semibold text-foreground">还没有有声书</Text>
              <Text class="text-xs text-muted-foreground text-center" style={{ maxWidth: 260, lineHeight: 19 }}>
                在任意来源的专辑详情页中，点击收藏即可存入有声书，跨来源集中展示并自动记忆收听进度。
              </Text>
            </View>
          </View>
        </If>
      </View>}>
      {(book, index) => {
        const source = computed(() => sourceIdentity(p.snapshot, book().sourceId));
        const progress = () => book().progress;
        const playing = () => isBookPlaying(book());
        const duration = () => progress()?.duration ?? 0;
        const ratio = () => chapterFraction(progress());
        const metaLine = () => {
          const prog = progress();
          if (prog) {
            const time = duration() > 0
              ? `${formatAudiobookTime(prog.position)} / ${formatAudiobookTime(duration())}`
              : `已听 ${formatAudiobookTime(prog.position)}`;
            if (prog.trackIndex != null) return `第 ${prog.trackIndex + 1} 集 · ${time}`;
            return `${prog.track.title} · ${time}`;
          }
          return book().trackCount ? `${source().title} · 共 ${book().trackCount} 集` : `${source().title} · 尚未开始`;
        };
        return <View class="mx-(--mobile-page-inset)">
          <If when={index() > 0}>
            <View class="bg-border" style={{ marginLeft: 68, height: 1 / pixelRatio() }} />
          </If>
          <View class="h-[74px] flex-row items-center gap-2">
            <View role="button" focusable accessibilityLabel={`${book().title}，${metaLine()}，长按管理`}
              onPress={() => openDetail(book())} onLongPress={() => { Haptics.impact("medium"); menuBook.set(book()); }}
              class={`flex-1 h-full min-w-0 flex-row items-center gap-3.5 active:opacity-65 ${focus}`}>
              <View class="rounded-xl shrink-0" style={{ width: 54, height: 54, ...coverElevation() }}>
                <View class="size-full rounded-xl overflow-hidden">
                  <ShelfCover src={book().cover ?? progress()?.track.cover} class="size-full" />
                  <If when={!!progress() && duration() > 0}>
                    <View class="absolute inset-x-0 bottom-0 h-[3px] pointer-events-none" style={{ backgroundColor: "#00000059" }}>
                      <View class="h-full" style={{ width: `${Math.max(4, Math.round(ratio() * 100))}%`, backgroundColor: "#ffffff" }} />
                    </View>
                  </If>
                  <View class="absolute inset-0 rounded-xl pointer-events-none"
                    style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }} />
                </View>
              </View>
              <View class="flex-1 min-w-0 gap-1">
                <Text class={`text-[15px] font-semibold ${playing() ? "text-primary" : "text-foreground"}`} style={singleLine}>
                  {book().title}
                </Text>
                <View class="flex-row items-center gap-1.5 min-w-0">
                  <If when={!!source().logo}>
                    <Image src={source().logo!} class="size-3 shrink-0 rounded-full" style={{ objectFit: "cover" }} />
                  </If>
                  <Text class={`flex-1 min-w-0 text-xs text-muted-foreground ${progress() ? "" : "opacity-75"}`}
                    style={{ ...singleLine, fontVariant: ["tabular-nums"] }}>
                    {metaLine()}
                  </Text>
                </View>
              </View>
            </View>
            <Pressable accessibilityLabel={playing() ? `暂停 ${book().title}` : progress() ? `继续播放 ${book().title}` : `开始播放 ${book().title}`}
              disabled={busyRef() === book().reference} onPress={() => { Haptics.impact("light"); void resume(book()); }}
              class={`size-(--mobile-touch-target) -mr-1.5 shrink-0 items-center justify-center active:opacity-60 disabled:opacity-40 ${focus}`}>
              <View class={`size-8 rounded-full items-center justify-center ${playing() ? "bg-primary-soft" : "bg-mobile-group-surface"}`}
                style={playing() ? undefined : { borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
                <Icon name={playing() ? "pause" : "play"} class="size-3" color={playing() ? "primary-soft-foreground" : "foreground"} />
              </View>
            </Pressable>
          </View>
        </View>;
      }}
    </List>

    <Sheet open={!!menuBook()} title="管理有声书" close={closeMenu} customHeading fixedDetent={menuDetent()} hideCancel
      surfaceColor={token("background")}>
      <If when={!!activeMenuBook()}>
        {() => {
          const book = () => activeMenuBook()!;
          const source = computed(() => sourceIdentity(p.snapshot, book().sourceId));
          return <View>
            <View class="flex-row items-center gap-3 px-1">
              <View class="size-11 shrink-0 rounded-xl overflow-hidden"
                style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
                <ShelfCover src={book().cover ?? book().progress?.track.cover} class="size-full" />
              </View>
              <View class="flex-1 min-w-0 gap-0.5">
                <Text class="text-[15px] font-semibold text-foreground" style={singleLine}>{book().title}</Text>
                <SourceBadge title={source().title} logo={source().logo}
                  suffix={book().trackCount ? `${book().trackCount} 集` : undefined} />
              </View>
              <Pressable accessibilityLabel="关闭" onPress={closeMenu} hitSlop={6}
                class={`size-8 shrink-0 rounded-full bg-mobile-group-surface items-center justify-center active:opacity-60 ${focus}`}
                style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
                <Icon name="close" class="size-3.5" color="muted-foreground" />
              </Pressable>
            </View>

            <View class="mt-4 rounded-2xl bg-mobile-group-surface overflow-hidden"
              style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
              <If when={!isBookPlaying(book())}>
                <SheetCommand title={book().progress ? "继续播放" : "开始播放"} icon="play"
                  onPress={() => { const b = book(); closeMenu(); void resume(b); }} />
                <View class="bg-border" style={{ marginLeft: 56, height: 1 / pixelRatio() }} />
              </If>
              <SheetCommand title="查看章节目录" icon="playlist" chevron
                onPress={() => { const b = book(); closeMenu(); openDetail(b); }} />
              <If when={!!book().progress}>
                <View class="bg-border" style={{ marginLeft: 56, height: 1 / pixelRatio() }} />
                <SheetCommand title="重置收听进度" icon="clock"
                  onPress={() => {
                    const b = book();
                    closeMenu();
                    p.core.audiobooks.clearProgress(b.reference);
                    toast.show({ title: "已重置收听进度", tone: "success" });
                  }} />
              </If>
            </View>

            <View class="mt-3 rounded-2xl bg-mobile-group-surface overflow-hidden"
              style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
              <SheetCommand title="移出有声书" icon="trash" destructive
                onPress={() => {
                  const b = book();
                  closeMenu();
                  p.core.audiobooks.remove(b.reference);
                  toast.show({ title: "已移出有声书", tone: "success" });
                }} />
            </View>
          </View>;
        }}
      </If>
    </Sheet>
  </View>;
}
