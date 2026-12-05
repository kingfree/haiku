import { computed, pixelRatio, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { artistCredit, shelfItems, type FeedItem, type HomeShelf } from "../../state/home";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { coverElevation, ShelfCover } from "./ShelfCover";

/** Visual arrangement of one virtualized waterfall row in the mobile editorial feed. */
export type EditorialFeedLayout = "spotlight" | "pair-left" | "pair-right";

/** A whole horizontal shelf or one editorial waterfall row (1 spotlight or 2 asymmetric cards). */
export type EditorialSection = HomeShelf & {
  continued: boolean;
  feed?: FeedItem[];
  feedLayout?: EditorialFeedLayout;
  /** Alternates consecutive horizontal track shelves between cover-tinted cards and visual poster strips. */
  trackVariant?: "ambient" | "poster";
};

const FEED_CYCLE: readonly EditorialFeedLayout[] = ["spotlight", "pair-left", "pair-right"];
const FEED_GAP = 12;
const FEED_ROW_GAP = 14;
const KIND_LABELS: Record<string, string> = {
  playlists: "歌单",
  playlist: "歌单",
  albums: "专辑",
  album: "专辑",
  tracks: "单曲",
  track: "单曲",
  radio: "电台",
  toplists: "榜单",
  toplist: "榜单",
  artists: "歌手",
  artist: "歌手",
  program: "节目",
};

function rowCapacity(layout: EditorialFeedLayout): number {
  return layout === "spotlight" ? 1 : 2;
}

/**
 * Packs consecutive feed shelves into a repeating 5-item editorial cadence:
 * 1 full-width spotlight poster followed by two mirrored asymmetric bento pairs.
 */
export function editorialSectionRows(shelves: HomeShelf[]): EditorialSection[] {
  const rows: EditorialSection[] = [];
  let runIndex = 0;
  let runTitle = "";
  let trackShelfCount = 0;
  for (const shelf of shelves) {
    if (shelf.layout === "feed") {
      if (shelf.title !== runTitle) {
        runTitle = shelf.title;
        runIndex = 0;
      }
      for (const item of shelfItems(shelf)) {
        const previous = rows[rows.length - 1];
        if (
          previous?.feed &&
          previous.title === shelf.title &&
          previous.feedLayout &&
          previous.feed.length < rowCapacity(previous.feedLayout)
        ) {
          previous.feed.push(item);
        } else {
          const layout = FEED_CYCLE[runIndex % FEED_CYCLE.length];
          const continued = previous?.title === shelf.title;
          rows.push({ ...shelf, id: item.key, continued, feed: [item], feedLayout: layout });
          runIndex += 1;
        }
      }
    } else {
      runTitle = "";
      runIndex = 0;
      const previous = rows[rows.length - 1];
      const trackVariant = shelf.kind === "tracks" ? (trackShelfCount++ % 2 === 0 ? "ambient" : "poster") : undefined;
      rows.push({ ...shelf, continued: !previous?.feed && previous?.title === shelf.title, trackVariant });
    }
  }
  return rows;
}

function sameEditorialRow(a: EditorialSection, b: EditorialSection) {
  return a.title === b.title && a.continued === b.continued && a.kind === b.kind &&
    a.feedLayout === b.feedLayout && a.trackVariant === b.trackVariant && a.items === b.items && a.entries === b.entries && a.more === b.more &&
    (a.feed === b.feed || !!a.feed && !!b.feed && a.feed.length === b.feed.length &&
      a.feed.every((item, i) => item === b.feed![i]));
}

/** Keeps unchanged virtualized rows stable across continuation appends. */
export function createEditorialSections(shelves: () => HomeShelf[]) {
  let previous = new Map<string, EditorialSection>();
  const rows = computed(() => {
    const next = new Map<string, EditorialSection>();
    const result = editorialSectionRows(shelves()).map(row => {
      const old = previous.get(row.id);
      const kept = old && sameEditorialRow(old, row) ? old : row;
      next.set(row.id, kept);
      return kept;
    });
    previous = next;
    return result;
  });
  return { rows };
}

function pairMetrics(listWidth: number) {
  const contentWidth = Math.max(240, listWidth - 2 * token("mobile-page-inset"));
  const inner = contentWidth - FEED_GAP;
  const galleryW = Math.round(inner * 0.44);
  const posterW = inner - galleryW;
  const coverSize = Math.max(96, galleryW - 16);
  // Gallery card: 8px top pad + square cover + 8px gap + 34px 2-line title + 4px + 14px meta + 8px bottom pad.
  const pairH = coverSize + 76;
  const spotlightH = Math.round(Math.max(196, Math.min(234, contentWidth * 0.56)));
  return { contentWidth, galleryW, posterW, pairH, spotlightH };
}

/** Estimated height for virtualized editorial feed rows at the current viewport width. */
export function editorialRowHeight(listWidth: number) {
  const { pairH, spotlightH } = pairMetrics(listWidth);
  return FEED_ROW_GAP + Math.round((spotlightH + pairH * 2) / 3);
}

function cardRef(card: FeedItem) {
  return card.kind === "entries" ? card.item.to?.reference : card.item.reference;
}

function cardKindLabel(card: FeedItem): string {
  const refKind = cardRef(card)?.kind;
  return (refKind && KIND_LABELS[refKind]) || KIND_LABELS[card.kind] || "推荐";
}

function cardSubtitle(card: FeedItem): string {
  const item = card.item;
  if (card.kind === "tracks") return artistCredit(item.artists ?? []);
  if (Array.isArray(item.artists) && item.artists.length) return artistCredit(item.artists);
  if (typeof item.creator === "string" && item.creator) return item.creator;
  if (typeof item.host === "string" && item.host) return item.host;
  if (typeof item.subtitle === "string" && item.subtitle) return item.subtitle;
  if (typeof item.description === "string" && item.description) return item.description;
  const count = item.trackCount ?? item.track_count;
  if (typeof count === "number" && count > 0) return `${count} 首`;
  const episodes = item.episodeCount ?? item.episode_count;
  if (typeof episodes === "number" && episodes > 0) return `${episodes} 期`;
  return "";
}

function cardBadgeMeta(card: FeedItem): string {
  const item = card.item;
  const count = item.trackCount ?? item.track_count;
  if (typeof count === "number" && count > 0) return `${count} 首`;
  if (typeof item.year === "number" && item.year > 0) return String(item.year);
  if (Array.isArray(item.quality) && item.quality.length) return String(item.quality[0]).toUpperCase();
  return "";
}

function isCardPlayable(card: FeedItem): boolean {
  if (card.kind === "tracks") return true;
  const refKind = cardRef(card)?.kind;
  return !!refKind && ["playlist", "album", "radio", "toplist", "program"].includes(refKind);
}

function isCardPlaying(card: FeedItem, playingKey: string): boolean {
  if (!playingKey || card.kind !== "tracks") return false;
  return `${card.item.source}:${card.item.id}` === playingKey;
}

function isArtistCard(card: FeedItem): boolean {
  return card.kind === "artists" || cardRef(card)?.kind === "artist";
}

function GlassTag(p: { label: string; playing?: boolean; compact?: boolean }) {
  return <View class={`${p.compact ? "h-[22px] px-2" : "h-6 px-2.5"} rounded-full flex-row items-center gap-1`}
    style={{
      backgroundColor: p.playing ? token("primary") : "#1412126e",
      borderWidth: 1 / pixelRatio(),
      borderColor: p.playing ? "#ffffff4d" : "#ffffff42",
    }}>
    <If when={!!p.playing}><Icon name="nowPlaying" class="size-2.5" color="primary-foreground" /></If>
    <Text class={p.playing ? "font-semibold text-primary-foreground" : "font-semibold text-cover-foreground"}
      style={{ fontSize: p.compact ? 10 : 11, lineHeight: p.compact ? 12 : 14, numberOfLines: 1 }}>
      {p.playing ? "正在播放" : p.label}
    </Text>
  </View>;
}

function SpotlightCard(p: {
  card: FeedItem; height: number; playing: boolean; busy: boolean;
  open: (item: FeedItem) => void; play: (item: FeedItem) => void;
}) {
  const subtitle = () => cardSubtitle(p.card);
  const meta = () => cardBadgeMeta(p.card);
  const playable = () => isCardPlayable(p.card);
  const onPlay = () => { Haptics.impact("light"); p.play(p.card); };

  return <View class="w-full rounded-[22px]" style={{ height: p.height, ...coverElevation() }}>
    <View class="absolute inset-0 rounded-[22px] overflow-hidden">
      <ShelfCover src={p.card.item.cover} class="absolute inset-0" />
      <View class="absolute inset-x-0 top-0 pointer-events-none"
        style={{ height: "36%", backgroundImage: "linear-gradient(to bottom, #00000059, #00000000)" }} />
      <View class="absolute inset-x-0 bottom-0 pointer-events-none"
        style={{ height: "72%", backgroundImage: "linear-gradient(to top, #000000d9 0%, #0000007a 48%, #00000000 100%)" }} />
      <View class="absolute inset-0 rounded-[22px] pointer-events-none"
        style={{ borderWidth: 1, borderColor: token("mobile-hero-edge") }} />
    </View>
    <Button accessibilityLabel={p.card.kind === "tracks" ? `播放${p.card.item.title}` : p.card.item.title}
      onPress={() => p.open(p.card)}
      class={`absolute inset-0 justify-between p-4 active:opacity-75 ${focus}`}>
      <View class="w-full flex-row items-center justify-between gap-2">
        <GlassTag label={cardKindLabel(p.card)} playing={p.playing} />
        <If when={!!meta()}><GlassTag label={meta()} compact /></If>
      </View>
      <View class="w-full flex-row items-end gap-3">
        <View class="flex-1 min-w-0 gap-1" style={{ paddingRight: playable() ? 52 : 0 }}>
          <Text class="font-bold text-cover-foreground"
            style={{ fontSize: 17, lineHeight: 22, numberOfLines: 2, textOverflow: "ellipsis" }}>
            {p.card.item.title}
          </Text>
          <If when={!!subtitle()}>
            <Text class="text-cover-foreground opacity-85"
              style={{ fontSize: 12, lineHeight: 16, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {subtitle()}
            </Text>
          </If>
        </View>
      </View>
    </Button>
    <If when={playable()}>
      <Button accessibilityLabel={`播放${p.card.item.title}`} disabled={p.busy} onPress={onPlay}
        hitSlop={4}
        class={`absolute right-4 bottom-4 size-11 rounded-full items-center justify-center active:opacity-65 disabled:opacity-40 ${focus}`}
        style={{
          backgroundColor: "#ffffffe8",
          borderWidth: 1,
          borderColor: "#ffffff",
        }}>
        <Icon name={p.playing ? "nowPlaying" : "play"} tint={token("mobile-hero-play-icon")} class="size-[19px]" />
      </Button>
    </If>
  </View>;
}

function LiquidPosterCard(p: {
  card: FeedItem; width: number; height: number; playing: boolean; busy: boolean;
  open: (item: FeedItem) => void; play: (item: FeedItem) => void;
}) {
  const subtitle = () => cardSubtitle(p.card);
  const playable = () => isCardPlayable(p.card);
  const onPlay = () => { Haptics.impact("light"); p.play(p.card); };

  return <View class="shrink-0 rounded-[20px]" style={{ width: p.width, height: p.height, ...coverElevation() }}>
    <View class="absolute inset-0 rounded-[20px] overflow-hidden">
      <ShelfCover src={p.card.item.cover} class="absolute inset-0" />
      <View class="absolute inset-x-0 top-0 pointer-events-none"
        style={{ height: "34%", backgroundImage: "linear-gradient(to bottom, #00000052, #00000000)" }} />
      <View class="absolute inset-x-0 bottom-0 pointer-events-none"
        style={{ height: "72%", backgroundImage: "linear-gradient(to top, #000000d9 0%, #00000070 46%, #00000000 100%)" }} />
      <View class="absolute inset-0 rounded-[20px] pointer-events-none"
        style={{ borderWidth: 1, borderColor: token("mobile-hero-edge") }} />
    </View>
    <Button accessibilityLabel={p.card.kind === "tracks" ? `播放${p.card.item.title}` : p.card.item.title}
      onPress={() => p.open(p.card)}
      class={`absolute inset-0 items-start justify-between p-3 active:opacity-75 ${focus}`}>
      <GlassTag label={cardKindLabel(p.card)} playing={p.playing} compact />
      <View class="w-full gap-0.5" style={{ paddingRight: playable() ? 38 : 0 }}>
        <Text class="font-bold text-cover-foreground"
          style={{ fontSize: 14, lineHeight: 18.5, numberOfLines: 2, textOverflow: "ellipsis" }}>
          {p.card.item.title}
        </Text>
        <If when={!!subtitle()}>
          <Text class="text-cover-foreground opacity-80"
            style={{ fontSize: 11, lineHeight: 15, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {subtitle()}
          </Text>
        </If>
      </View>
    </Button>
    <If when={playable()}>
      <Button accessibilityLabel={`播放${p.card.item.title}`} disabled={p.busy} onPress={onPlay}
        hitSlop={6}
        class={`absolute right-3 bottom-3 size-[34px] rounded-full items-center justify-center active:opacity-65 disabled:opacity-40 ${focus}`}
        style={{
          backgroundColor: "#14121275",
          borderWidth: 1 / pixelRatio(),
          borderColor: "#ffffff66",
        }}>
        <Icon name={p.playing ? "nowPlaying" : "play"} color="cover-foreground" class="size-4" />
      </Button>
    </If>
  </View>;
}

function GalleryCard(p: {
  card: FeedItem; width: number; height: number; playing: boolean; busy: boolean;
  open: (item: FeedItem) => void; play: (item: FeedItem) => void;
}) {
  const subtitle = () => cardSubtitle(p.card) || cardKindLabel(p.card);
  const artist = () => isArtistCard(p.card);
  const playable = () => isCardPlayable(p.card);
  const onPlay = () => { Haptics.impact("light"); p.play(p.card); };

  return <View class="shrink-0 rounded-[20px] bg-mobile-group-surface p-2"
    style={{
      width: p.width,
      height: p.height,
      borderWidth: 1 / pixelRatio(),
      borderColor: token("border"),
    }}>
    <Button accessibilityLabel={p.card.kind === "tracks" ? `播放${p.card.item.title}` : p.card.item.title}
      onPress={() => p.open(p.card)}
      class={`flex-1 items-stretch active:opacity-70 ${focus}`}>
      <View class={`w-full aspect-square overflow-hidden ${artist() ? "rounded-full" : "rounded-[14px]"}`}
        style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
        <ShelfCover src={p.card.item.cover} class={`absolute inset-0 ${artist() ? "rounded-full" : "rounded-[14px]"}`} />
        <If when={p.playing}>
          <View class="absolute left-2 top-2 h-5 px-1.5 rounded-full bg-primary flex-row items-center gap-1 pointer-events-none">
            <Icon name="nowPlaying" class="size-2.5" color="primary-foreground" />
          </View>
        </If>
      </View>
      <View class="flex-1 justify-between pt-2 px-0.5">
        <Text class="font-semibold text-foreground"
          style={{ fontSize: 13, lineHeight: 17, numberOfLines: 2, textOverflow: "ellipsis" }}>
          {p.card.item.title}
        </Text>
        <Text class="text-muted-foreground"
          style={{ fontSize: 11, lineHeight: 14, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {subtitle()}
        </Text>
      </View>
    </Button>
    <If when={playable() && !artist()}>
      <Button accessibilityLabel={`播放${p.card.item.title}`} disabled={p.busy} onPress={onPlay}
        hitSlop={8}
        class={`absolute right-3.5 size-7 rounded-full items-center justify-center active:opacity-65 disabled:opacity-40 ${focus}`}
        style={{
          top: Math.max(8, p.width - 42),
          backgroundColor: "#1412127a",
          borderWidth: 1 / pixelRatio(),
          borderColor: "#ffffff45",
        }}>
        <Icon name={p.playing ? "nowPlaying" : "play"} color="cover-foreground" class="size-3.5" />
      </Button>
    </If>
  </View>;
}

/** Renders one editorial waterfall row: a spotlight feature poster or a mirrored asymmetric pair. */
export function EditorialFeedRow(p: {
  items: FeedItem[];
  layout: EditorialFeedLayout;
  width: number;
  playingKey: string;
  busy: boolean;
  open: (item: FeedItem) => void;
  play: (item: FeedItem) => void;
}) {
  const metrics = () => pairMetrics(p.width || 375);
  const single = () => p.layout === "spotlight" || p.items.length === 1;
  const posterLeft = () => p.layout === "pair-left";

  // Single-item rows (spotlight beat or trailing odd item) always span full width without empty holes.
  return <If when={single()} else={
    <View class="px-(--mobile-page-inset) flex-row items-stretch" style={{ gap: FEED_GAP }}>
      <If when={posterLeft()} else={<>
        <GalleryCard card={p.items[0]} width={metrics().galleryW} height={metrics().pairH}
          playing={isCardPlaying(p.items[0], p.playingKey)} busy={p.busy} open={p.open} play={p.play} />
        <LiquidPosterCard card={p.items[1]} width={metrics().posterW} height={metrics().pairH}
          playing={isCardPlaying(p.items[1], p.playingKey)} busy={p.busy} open={p.open} play={p.play} />
      </>}>
        <LiquidPosterCard card={p.items[0]} width={metrics().posterW} height={metrics().pairH}
          playing={isCardPlaying(p.items[0], p.playingKey)} busy={p.busy} open={p.open} play={p.play} />
        <GalleryCard card={p.items[1]} width={metrics().galleryW} height={metrics().pairH}
          playing={isCardPlaying(p.items[1], p.playingKey)} busy={p.busy} open={p.open} play={p.play} />
      </If>
    </View>
  }>
    <View class="px-(--mobile-page-inset)">
      <SpotlightCard card={p.items[0]} height={metrics().spotlightH}
        playing={isCardPlaying(p.items[0], p.playingKey)} busy={p.busy} open={p.open} play={p.play} />
    </View>
  </If>;
}
