import {
  computed, effect, List, pixelRatio, reduceMotion, Scroll,
  signal, Text, token, View, windowSize, type ListRef,
} from "nsh";
import { Button } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { playableEntryType, type HomeEntry } from "../../state/home";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { GlassPopover } from "./GlassPopover";
import { Choice } from "./kit";
import { coverElevation, ShelfCover } from "./ShelfCover";

const entryKey = (entry: HomeEntry) => JSON.stringify(entry.to.reference);
const HERO_CAPTIONS: Record<string, string> = {
  radio: "私人电台 · 点击即刻漫游",
  playlist: "精选歌单 · 为你推荐",
  album: "推荐专辑 · 完整收录",
  toplist: "热门榜单 · 实时更新",
  program: "精选节目 · 放松片刻",
};

/** Compact widescreen poster height derived from the inner stage width. */
export function heroPosterHeight(stageWidth: number) {
  return Math.round(Math.max(188, Math.min(220, stageWidth * 0.56)));
}

function HeroPosterStage(p: {
  entries: HomeEntry[]; width: number; fallbackCover?: string; busy: boolean;
  open: (entry: HomeEntry) => void; play: (entry: HomeEntry) => void;
  onActiveCover?: (cover: string | undefined) => void;
}) {
  const index = signal(0);
  const menuOpen = signal(false);
  let pager: ListRef | undefined;

  const stageW = () => Math.max(240, (p.width || windowSize().width) - 2 * token("mobile-page-inset"));
  const stageH = () => heroPosterHeight(stageW());
  const count = () => p.entries.length;
  const activeTitle = () => (p.entries[index()] ?? p.entries[0])?.title ?? "";

  effect(() => {
    const max = Math.max(0, p.entries.length - 1);
    menuOpen.set(false);
    if (index() > max) {
      index.set(0);
      pager?.scrollToOffset({ offset: 0, animated: false });
    }
  });

  effect(() => {
    const active = p.entries[index()] ?? p.entries[0];
    p.onActiveCover?.(active?.cover || p.fallbackCover);
  });

  let lastW = 0;
  effect(() => {
    const w = stageW();
    if (w !== lastW) {
      lastW = w;
      pager?.scrollToOffset({ offset: w * index(), animated: false });
    }
  });

  function select(next: number) {
    const clamped = Math.max(0, Math.min(count() - 1, next));
    if (clamped !== index()) Haptics.selection();
    index.set(clamped);
    pager?.scrollToOffset({ offset: stageW() * clamped, animated: !reduceMotion() });
  }

  function onSwipeEnd(x: number) {
    const next = Math.max(0, Math.min(count() - 1, Math.round(x / Math.max(1, stageW()))));
    if (next !== index()) {
      Haptics.selection();
      index.set(next);
    }
  }

  return <View class="px-(--mobile-page-inset)">
    <View testID="hero-poster-stage" class="w-full rounded-[20px]" style={{ height: stageH(), ...coverElevation() }}>
      <View class="absolute inset-0 rounded-[20px] overflow-hidden">
        <List horizontal pagingEnabled scrollbar={false} class="size-full"
          each={p.entries} keyExtractor={entryKey} estimatedItemSize={stageW()}
          ref={r => { pager = r; }} onScrollEnd={e => onSwipeEnd(e.offset.x)}>
          {entry => {
            const refKind = () => entry().to.reference.kind;
            return <View class="relative shrink-0 overflow-hidden" style={{ width: stageW(), height: stageH() }}>
              <ShelfCover src={entry().cover || p.fallbackCover} class="absolute inset-0" />
              <View class="absolute inset-x-0 top-0 pointer-events-none"
                style={{ height: "26%", backgroundImage: "linear-gradient(to bottom, #0000004d, #00000000)" }} />
              <View class="absolute inset-x-0 bottom-0 pointer-events-none"
                style={{ height: "64%", backgroundImage: "linear-gradient(to top, #000000e0 0%, #00000080 46%, #00000000 100%)" }} />
              <Button accessibilityLabel={entry().title} disabled={p.busy && refKind() === "radio"}
                onPress={() => p.open(entry())}
                class={`absolute inset-0 justify-end p-4 active:opacity-80 ${focus}`}>
                <View class="w-full gap-0.5" style={{ paddingRight: 56 }}>
                  <Text class="font-medium text-cover-foreground opacity-80"
                    style={{ fontSize: 11, lineHeight: 14, numberOfLines: 1 }}>
                    {HERO_CAPTIONS[refKind()] ?? "为你精选"}
                  </Text>
                  <Text class="font-bold text-cover-foreground"
                    style={{ fontSize: 20, lineHeight: 25, numberOfLines: 2, textOverflow: "ellipsis" }}>
                    {entry().title}
                  </Text>
                </View>
              </Button>
              <Button accessibilityLabel={`播放${entry().title}`} disabled={p.busy}
                onPress={() => { Haptics.impact("light"); p.play(entry()); }}
                hitSlop={6}
                class={`absolute right-4 bottom-4 size-11 rounded-full items-center justify-center active:opacity-65 disabled:opacity-40 ${focus}`}
                style={{
                  backgroundColor: "#ffffffeb",
                  borderWidth: 1,
                  borderColor: "#ffffff",
                }}>
                <Icon name="play" tint={token("mobile-hero-play-icon")} class="size-[18px]" />
              </Button>
            </View>;
          }}
        </List>

        <If when={count() > 1}>
          <View class="absolute top-3 right-3" style={{ maxWidth: stageW() - 24 }}>
            <GlassPopover open={menuOpen()} onOpenChange={menuOpen.set} offset={6}
              trigger={<View testID="hero-poster-dropdown" role="button" focusable
                accessibilityLabel={`切换推荐海报，当前${activeTitle()}`}
                class={`h-8 pl-3 pr-2.5 rounded-full flex-row items-center gap-1.5 active:opacity-70 ${focus}`}
                style={{
                  backgroundColor: "#1412127a",
                  borderWidth: 1 / pixelRatio(),
                  borderColor: "#ffffff45",
                }}>
                <Text class="font-semibold text-cover-foreground"
                  style={{ fontSize: 12, lineHeight: 15, numberOfLines: 1, textOverflow: "ellipsis", maxWidth: stageW() - 92 }}>
                  {activeTitle()}
                </Text>
                <View style={{ rotate: menuOpen() ? "180deg" : "0deg" }}>
                  <Icon name="down" class="size-3.5" color="cover-foreground" />
                </View>
              </View>}>
              <Scroll scrollbar={false} style={{ maxHeight: 280 }}>
                <View role="menu" class="gap-0.5" style={{ minWidth: 168, maxWidth: Math.min(240, stageW() - 32) }}>
                  <Each of={p.entries}>{(entry, i) =>
                    <Choice menu title={entry().title} selected={index() === i()}
                      onPress={() => { menuOpen.set(false); select(i()); }} />}
                  </Each>
                </View>
              </Scroll>
            </GlassPopover>
          </View>
        </If>

        <View class="absolute inset-0 rounded-[20px] pointer-events-none"
          style={{ borderWidth: 1, borderColor: token("mobile-hero-edge") }} />
      </View>
    </View>
  </View>;
}

/** Playable hero poster stage with unified dropdown switcher, plus shortcut pills. */
export function DiscoverEntries(props: {
  entries: HomeEntry[]; width: number; fallbackCover?: string; busy: boolean;
  open: (entry: HomeEntry) => void; play: (entry: HomeEntry) => void;
  onActiveCover?: (cover: string | undefined) => void;
}) {
  const runs = computed(() => {
    const groups: { cards: boolean; entries: HomeEntry[] }[] = [];
    for (const entry of props.entries) {
      const cards = !!playableEntryType(entry), last = groups.at(-1);
      if (last?.cards === cards) last.entries.push(entry);
      else groups.push({ cards, entries: [entry] });
    }
    return groups;
  });
  return <View class="gap-3">
    <Each of={runs()}>{(run, runIndex) => <View><If when={run().cards}>
      <HeroPosterStage entries={run().entries} width={props.width} fallbackCover={props.fallbackCover}
        busy={props.busy} open={props.open} play={props.play}
        onActiveCover={runIndex() === 0 ? props.onActiveCover : undefined} />
    </If>
    <If when={!run().cards}>
      <List horizontal scrollbar={false} each={run().entries} keyExtractor={entryKey}
        class="h-(--mobile-touch-target) shrink-0"
        contentStyle={{ paddingLeft: token("mobile-page-inset"), paddingRight: token("mobile-page-inset"), gap: 8 }}>
        {entry => <Button accessibilityLabel={entry().title} onPress={() => props.open(entry())}
          class={`h-(--mobile-touch-target) min-w-(--mobile-touch-target) justify-center active:opacity-60 ${focus}`}>
          <View class="h-9 rounded-full bg-mobile-search-surface px-3.5 items-center justify-center"
            style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
            <Text class="font-medium text-foreground" style={{ fontSize: 13, numberOfLines: 1 }}>{entry().title}</Text>
          </View>
        </Button>}
      </List>
    </If></View>}</Each>
  </View>;
}
