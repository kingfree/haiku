import { cleanup, computed, effect, Image, List, pixelRatio, safeArea, signal, Text, token, View } from "nsh";
import { Button as Pressable } from "nsh/base";
import type { Core } from "haiku/native";
import {
  chapterFraction, formatAudiobookTime, formatAudiobookUpdatedAt, mirrorAudiobooks, resumeAudiobook,
  type AudiobookEntry,
} from "../../state/audiobooks";
import { trackKey } from "../../state/playback";
import { sourceIdentity, type PluginSnapshot } from "../../state/plugins";
import { errorMessage, toast } from "../../state/toasts";
import { focus } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import type { MobileRoute } from "../tabs";
import { homeContentInset, homeScrollThrottle, type HomeScroll } from "../ui/homeScroll";
import { Sheet } from "../ui/kit";
import { coverElevation, ShelfCover } from "../ui/ShelfCover";

const singleLine = { numberOfLines: 1, textOverflow: "ellipsis" } as const;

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
  playing: boolean;
  busy: boolean;
  now: number;
  onResume: () => void;
  onOpen: () => void;
  onMore: () => void;
}) {
  const progress = () => p.book.progress!;
  const duration = () => progress().duration ?? 0;
  const ratio = () => chapterFraction(progress());
  const timeText = () => duration() > 0
    ? `${formatAudiobookTime(progress().position)} / ${formatAudiobookTime(duration())}`
    : `已听 ${formatAudiobookTime(progress().position)}`;
  const chapterBadge = () => {
    const idx = progress().trackIndex;
    const total = p.book.trackCount;
    if (idx != null && total) return `第 ${idx + 1} / ${total} 集`;
    if (idx != null) return `第 ${idx + 1} 集`;
    if (total) return `共 ${total} 集`;
    return "";
  };

  return <View class="mx-(--mobile-page-inset) mt-1.5 mb-5 rounded-[20px] bg-mobile-group-surface p-4 gap-3.5"
    style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
    <View class="flex-row items-center justify-between gap-2">
      <SourceBadge title={p.source.title} logo={p.source.logo} suffix={formatAudiobookUpdatedAt(progress().updatedAt, p.now)} />
      <Pressable accessibilityLabel={`管理 ${p.book.title}`} hitSlop={8} onPress={p.onMore}
        class={`size-7 -mr-1 shrink-0 rounded-full items-center justify-center active:opacity-60 ${focus}`}>
        <Icon name="more" small color="muted-foreground" />
      </Pressable>
    </View>

    <Pressable accessibilityLabel={`打开有声书 ${p.book.title}`} onPress={p.onOpen}
      class={`flex-row items-center gap-3.5 active:opacity-70 ${focus}`}>
      <View class="rounded-2xl shrink-0" style={{ width: 76, height: 76, ...coverElevation() }}>
        <ShelfCover src={p.book.cover ?? progress().track.cover} class="size-full rounded-2xl" />
        <View class="absolute inset-0 rounded-2xl pointer-events-none"
          style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }} />
      </View>
      <View class="flex-1 min-w-0 gap-1.5">
        <Text class="text-base font-semibold text-foreground"
          style={{ lineHeight: 21, numberOfLines: 2, textOverflow: "ellipsis" }}>
          {p.book.title}
        </Text>
        <Text class="text-xs text-muted-foreground" style={singleLine}>
          {progress().track.title}
        </Text>
        <View class="gap-1 pt-0.5">
          <If when={duration() > 0}>
            <View class="h-1 rounded-full bg-muted overflow-hidden">
              <View class="h-full rounded-full bg-primary" style={{ width: `${Math.max(4, Math.round(ratio() * 100))}%` }} />
            </View>
          </If>
          <View class="flex-row items-center justify-between gap-2">
            <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>{timeText()}</Text>
            <If when={!!chapterBadge()}>
              <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>{chapterBadge()}</Text>
            </If>
          </View>
        </View>
      </View>
    </Pressable>

    <View class="flex-row items-center gap-2.5">
      <Pressable accessibilityLabel={p.playing ? `暂停 ${p.book.title}` : `继续播放 ${p.book.title}`} disabled={p.busy} onPress={p.onResume}
        class={`flex-1 h-10 rounded-full ${p.playing ? "bg-primary-soft" : "bg-primary"} flex-row items-center justify-center gap-1.5 active:opacity-75 disabled:opacity-40 ${focus}`}>
        <Icon name={p.playing ? "pause" : "play"} class="size-3.5" color={p.playing ? "primary-soft-foreground" : "primary-foreground"} />
        <Text class={`text-sm font-semibold ${p.playing ? "text-primary-soft-foreground" : "text-primary-foreground"}`}>
          {p.playing ? "暂停" : "继续播放"}
        </Text>
      </Pressable>
      <Pressable accessibilityLabel={`查看 ${p.book.title} 章节目录`} onPress={p.onOpen}
        class={`h-10 px-4 rounded-full bg-mobile-chip-surface items-center justify-center active:opacity-65 ${focus}`}>
        <Text class="text-sm font-medium text-foreground">章节目录</Text>
      </Pressable>
    </View>
  </View>;
}

/** Cross-plugin audiobook shelf with a live Continue Listening spotlight and per-book resume bookmarks. */
export function AudiobooksPage(p: {
  scroll: HomeScroll;
  core: Core;
  snapshot: PluginSnapshot;
  active: boolean;
  bottomInset: number;
  open: (route: MobileRoute) => void;
}) {
  const store = mirrorAudiobooks(p.core);
  type PlaybackHead = { key: string; active: boolean };
  const readHead = (snapshot: unknown): PlaybackHead => {
    const s = snapshot as { current?: { source: string; id: string }; status?: string } | null;
    return {
      key: s?.current ? trackKey(s.current) : "",
      active: s?.status === "playing" || s?.status === "loading",
    };
  };
  const head = signal<PlaybackHead>(readHead(p.core.player.snapshot()));
  cleanup(p.core.player.onState(snapshot => head.set(readHead(snapshot))));
  const busyRef = signal<string | null>(null);
  const menuBook = signal<AudiobookEntry | undefined>(undefined);
  const shownBook = signal<AudiobookEntry | undefined>(undefined);
  effect(() => { const current = menuBook(); if (current) shownBook.set(current); });

  const now = signal(Date.now());
  effect(() => {
    if (!p.active || !store.items().some(b => !!b.progress)) return;
    now.set(Date.now());
    const timer = setInterval(() => now.set(Date.now()), 60_000);
    cleanup(() => clearInterval(timer));
  });

  const spotlight = computed(() => {
    const first = store.items()[0];
    return first?.progress ? first : undefined;
  });
  const shelfItems = computed(() => {
    const hero = spotlight();
    return hero ? store.items().slice(1) : store.items();
  });

  function isBookPlaying(book: AudiobookEntry) {
    const h = head();
    if (!h.active || !h.key || !book.progress?.track) return false;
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

  return <View class="flex-1">
    <List ref={p.scroll.bindList} scrollValue={p.scroll.y} onScroll={p.scroll.onScroll}
      scrollEventThrottle={homeScrollThrottle} class="flex-1"
      each={shelfItems()} keyExtractor={b => b.reference} estimatedItemSize={98}
      contentStyle={{ paddingTop: homeContentInset(), paddingBottom: p.bottomInset }}
      header={<View>
        <If when={!!spotlight()}>
          {() => {
            const book = () => spotlight()!;
            const source = computed(() => sourceIdentity(p.snapshot, book().sourceId));
            return <AudiobookSpotlight book={book()} source={source()} playing={isBookPlaying(book())}
              busy={busyRef() === book().reference} now={now()}
              onResume={() => void resume(book())} onOpen={() => openDetail(book())} onMore={() => menuBook.set(book())} />;
          }}
        </If>
        <If when={shelfItems().length > 0}>
          <View class="mx-(--mobile-page-inset) mt-1 mb-2.5 flex-row items-center justify-between">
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
      {book => {
        const source = computed(() => sourceIdentity(p.snapshot, book().sourceId));
        const progress = () => book().progress;
        const playing = () => isBookPlaying(book());
        const duration = () => progress()?.duration ?? 0;
        const ratio = () => chapterFraction(progress());
        const metaSuffix = () => book().trackCount ? `${book().trackCount} 集` : undefined;
        const progressLine = () => {
          const prog = progress();
          if (!prog) return "尚未开始收听";
          return `${prog.track.title} · ${formatAudiobookTime(prog.position)}`;
        };
        return <View class="mx-(--mobile-page-inset) mb-2.5 rounded-2xl bg-mobile-group-surface flex-row items-center pr-2"
          style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
          <Pressable accessibilityLabel={`${book().title}，${progressLine()}`} onPress={() => openDetail(book())}
            class={`flex-1 min-w-0 p-3 flex-row items-center gap-3 active:opacity-65 ${focus}`}>
            <View class="rounded-xl shrink-0" style={{ width: 62, height: 62, ...coverElevation() }}>
              <ShelfCover src={book().cover ?? progress()?.track.cover} class="size-full rounded-xl" />
              <View class="absolute inset-0 rounded-xl pointer-events-none"
                style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }} />
            </View>
            <View class="flex-1 min-w-0 gap-1">
              <Text class="text-[14.5px] font-semibold text-foreground" style={singleLine}>{book().title}</Text>
              <SourceBadge title={source().title} logo={source().logo} suffix={metaSuffix()} />
              <Text class={`text-xs text-muted-foreground ${progress() ? "" : "opacity-70"}`}
                style={{ ...singleLine, fontVariant: ["tabular-nums"] }}>
                {progressLine()}
              </Text>
              <If when={!!progress() && duration() > 0}>
                <View class="h-[3px] mt-0.5 rounded-full bg-muted overflow-hidden">
                  <View class="h-full rounded-full bg-primary" style={{ width: `${Math.max(4, Math.round(ratio() * 100))}%` }} />
                </View>
              </If>
            </View>
          </Pressable>
          <View class="flex-row items-center gap-0.5 shrink-0">
            <Pressable accessibilityLabel={playing() ? `暂停 ${book().title}` : progress() ? `继续播放 ${book().title}` : `开始播放 ${book().title}`}
              disabled={busyRef() === book().reference} hitSlop={4} onPress={() => void resume(book())}
              class={`size-9 rounded-full ${playing() ? "bg-primary-soft" : "bg-mobile-chip-surface"} items-center justify-center active:opacity-60 disabled:opacity-40 ${focus}`}>
              <Icon name={playing() ? "pause" : "play"} class="size-3.5" color={playing() ? "primary-soft-foreground" : "primary"} />
            </Pressable>
            <Pressable accessibilityLabel={`更多操作 ${book().title}`} hitSlop={4} onPress={() => menuBook.set(book())}
              class={`size-8 rounded-full items-center justify-center active:opacity-60 ${focus}`}>
              <Icon name="more" small color="muted-foreground" />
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
