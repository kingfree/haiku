import { computed, signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import type { Core } from "haiku/native";
import {
  artistCredit, playableEntryType, playFeedTrack, playHomeEntry,
  type FeedItem, type HomeEntry, type HomeSection,
} from "../../state/home";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobileCard } from "../tabs";
import { CardShelf } from "./CardShelf";
import { DiscoverEntries } from "./DiscoverEntries";
import { DiscoverTracks } from "./DiscoverTracks";
import { coverElevation, ShelfCover } from "./ShelfCover";
import { TrackRowSkeleton } from "./TrackRow";

function ShelfMore(props: { title: string; open: () => void }) {
  const hitInset = (token("mobile-touch-target") - token("mobile-shelf-heading-height")) / 2;
  return <Button hitSlop={{ top: hitInset, bottom: hitInset }} accessibilityLabel={`更多${props.title}`} onPress={props.open}
    class={`h-(--mobile-shelf-heading-height) flex-row items-center gap-(--mobile-label-gap) rounded-full bg-muted px-(--mobile-shelf-more-inset) active:opacity-60 ${focus}`}>
    <Text class="text-muted-foreground" style={{ fontSize: token("mobile-shelf-caption-size") }}>更多</Text>
    <Icon name="right" class="size-(--mobile-shelf-more-icon-size)" color="muted-foreground" />
  </Button>;
}

function ShelfHeading(props: { title: string; more?: () => void }) {
  return <View class="h-(--mobile-shelf-heading-height) mb-(--mobile-shelf-heading-gap) flex-row items-center gap-(--mobile-label-gap) px-(--mobile-page-inset)">
    <Text class="flex-1 min-w-0 font-semibold text-foreground"
      style={{ fontSize: token("mobile-shelf-heading-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>{props.title}</Text>
    <If when={!!props.more}><ShelfMore title={props.title} open={() => props.more!()} /></If>
  </View>;
}

function FeedRow(props: { items: FeedItem[]; open: (item: FeedItem) => void }) {
  return <View class="px-(--mobile-page-inset) flex-row items-start gap-(--mobile-card-gap)">
    <Each of={props.items} key={card => card.key}>{card =>
      <Button class={`flex-1 min-w-0 items-stretch active:opacity-60 ${focus}`}
        accessibilityLabel={card().kind === "tracks" ? `播放${card().item.title}` : card().item.title}
        onPress={() => props.open(card())}>
        <View class="w-full aspect-square rounded-(--mobile-shelf-card-radius)" style={coverElevation()}>
          <ShelfCover src={card().item.cover} class="absolute inset-0 rounded-(--mobile-shelf-card-radius)" />
        </View>
        <Text class="mt-(--mobile-shelf-caption-gap) font-medium text-foreground" style={{ fontSize: token("mobile-shelf-title-size"), lineHeight: token("mobile-shelf-title-line"), numberOfLines: 1, textOverflow: "ellipsis" }}>{card().item.title}</Text>
        <If when={card().kind === "tracks"}>
          <Text class="mt-(--mobile-label-gap) text-muted-foreground" style={{ fontSize: token("mobile-feed-artist-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>
            {artistCredit(card().item.artists)}
          </Text>
        </If>
      </Button>}
    </Each>
    <If when={props.items.length === 1}><View class="flex-1" /></If>
  </View>;
}

function createAction() {
  const busy = signal(false), error = signal("");
  async function run(work: () => Promise<unknown>) {
    if (busy()) return;
    busy.set(true);
    error.set("");
    try { await work(); } catch (e) { error.set(String(e)); } finally { busy.set(false); }
  }
  return { busy, error, run };
}

// An in-flight request belongs to its data even after its virtual cell is recycled.
const actions = new WeakMap<object, ReturnType<typeof createAction>>();

/**
 * The height of a continued feed row of entries at this list width. Rows a fling skipped are laid out at the
 * estimate until they bind; matching it keeps their real size from shifting the content after the fling settles.
 */
export function feedRowHeight(width: number, columns: number) {
  const cover = (width - 2 * token("mobile-page-inset") - (columns - 1) * token("mobile-card-gap")) / columns;
  return token("mobile-feed-row-gap") + cover + token("mobile-shelf-caption-gap") + token("mobile-shelf-title-line");
}

/** Renders one source shelf or one recycled feed row with its own action feedback. */
export function DiscoverShelf(props: {
  section: HomeSection; first: boolean; width: number; core: Core; fallbackCover?: string;
  playingKey: string; open: (item: MobileCard) => void;
}) {
  const action = computed(() => {
    const section = props.section, key = section.feed?.[0] ?? section;
    let state = actions.get(key);
    if (!state) { state = createAction(); actions.set(key, state); }
    return state;
  });
  const hideHeading = () => props.first && !props.section.feed && props.section.kind === "entries"
    && props.section.entries.some(playableEntryType);
  const continued = () => props.section.feed && props.section.continued;
  const playEntry = (entry: HomeEntry) => void action().run(() => playHomeEntry(props.core, entry));
  function openEntry(entry: HomeEntry) {
    if (entry.to.reference.kind === "radio") playEntry(entry);
    else props.open({ title: entry.title, cover: entry.cover, reference: entry.to.reference });
  }
  function openCard(card: MobileCard) {
    if (card.reference?.kind === "radio") playEntry({ ...card, to: { reference: card.reference } });
    else props.open(card);
  }
  function openFeed(card: FeedItem) {
    if (card.kind === "tracks") void action().run(() => playFeedTrack(props.core, card));
    else if (card.kind === "entries") openEntry(card.item);
    else openCard(card.item);
  }
  function more() {
    openEntry({ title: props.section.title, to: props.section.more });
  }

  return <View class={continued() ? "pt-(--mobile-feed-row-gap)" : hideHeading()
    ? "pt-(--mobile-hero-first-gap)" : props.first ? "" : "pt-(--mobile-shelf-top)"}>
    <If when={!continued() && !hideHeading()}>
      <ShelfHeading title={props.section.title} more={props.section.more ? more : undefined} />
    </If>
    <If when={!!props.section.feed}><FeedRow items={props.section.feed!} open={openFeed} /></If>
    <If when={!props.section.feed && props.section.kind === "entries"}>
      <DiscoverEntries entries={props.section.entries} fallbackCover={props.fallbackCover}
        open={openEntry} play={playEntry} busy={action().busy()} />
    </If>
    <If when={!props.section.feed && props.section.kind === "tracks"}>
      <DiscoverTracks tracks={props.section.items} width={props.width} playingKey={props.playingKey} busy={action().busy()}
        play={index => void action().run(() => props.core.player.play(props.section.items, index))} />
    </If>
    <If when={!props.section.feed && props.section.kind !== "tracks" && props.section.kind !== "entries"}>
      <CardShelf kind={props.section.kind} cards={props.section.items} open={openCard} />
    </If>
    <If when={hideHeading() && !!props.section.more}>
      <View class="min-h-(--mobile-touch-target) items-end justify-center px-(--mobile-page-inset)"><ShelfMore title={props.section.title} open={more} /></View>
    </If>
    <If when={!!action().error()}>
      <Text role="alert" class="px-(--mobile-page-inset) text-destructive" style={{ fontSize: token("mobile-body-size") }}>{action().error()}</Text>
    </If>
  </View>;
}

/** Reserves the hero and song geometry while the first page loads. */
export function DiscoverSkeleton() {
  return <View accessibilityLabel="正在加载推荐" class="overflow-hidden pt-(--mobile-hero-first-gap)">
    <View class="px-(--mobile-page-inset) flex-row gap-(--mobile-card-gap)">
      <Each of={[0, 1]}>{() => <View class="w-(--mobile-hero-width) h-(--mobile-hero-height) shrink-0 rounded-(--mobile-hero-radius) bg-muted" />}</Each>
    </View>
    <View class="ml-(--mobile-page-inset) mr-(--mobile-track-peek-inset) mt-(--mobile-shelf-top) rounded-(--mobile-track-card-radius) bg-mobile-group-surface py-(--mobile-track-card-pad)">
      <Each of={[0, 1, 2]}>{() => <View class="px-(--mobile-track-card-inset)"><TrackRowSkeleton /></View>}</Each>
    </View>
  </View>;
}
