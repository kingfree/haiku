import { computed, pixelRatio, signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import type { Core } from "haiku/native";
import {
  playableEntryType, playFeedTrack, playHomeEntry,
  type FeedItem, type HomeEntry,
} from "../../state/home";
import { trackKey } from "../../state/playback";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobileCard } from "../tabs";
import { CardShelf } from "./CardShelf";
import { DiscoverEntries } from "./DiscoverEntries";
import { EditorialFeedRow, type EditorialSection } from "./DiscoverFeed";
import { DiscoverTracks } from "./DiscoverTracks";
import { TrackRowSkeleton } from "./TrackRow";

function ShelfMore(props: { title: string; open: () => void }) {
  const hitInset = (token("mobile-touch-target") - 28) / 2;
  return <Button hitSlop={{ top: hitInset, bottom: hitInset }} accessibilityLabel={`更多${props.title}`} onPress={props.open}
    class={`h-7 flex-row items-center gap-0.5 rounded-full bg-mobile-search-surface pl-2.5 pr-2 active:opacity-60 ${focus}`}
    style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
    <Text class="font-medium text-muted-foreground" style={{ fontSize: 12 }}>更多</Text>
    <Icon name="right" class="size-3.5" color="muted-foreground" />
  </Button>;
}

function ShelfHeading(props: { title: string; more?: () => void }) {
  return <View class="h-7 mb-2.5 flex-row items-center gap-2 px-(--mobile-page-inset)">
    <Text class="flex-1 min-w-0 font-bold text-foreground"
      style={{ fontSize: 19, lineHeight: 24, numberOfLines: 1, textOverflow: "ellipsis" }}>{props.title}</Text>
    <If when={!!props.more}><ShelfMore title={props.title} open={() => props.more!()} /></If>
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

/** Renders one source shelf or one recycled editorial waterfall row with its own action feedback. */
export function DiscoverShelf(props: {
  section: EditorialSection; first: boolean; width: number; core: Core; fallbackCover?: string;
  playingKey: string; isPlaying: boolean; open: (item: MobileCard) => void;
  onHeroCover?: (cover: string | undefined) => void;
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
  function playCard(card: MobileCard) {
    if (card.reference) playEntry({ title: card.title, cover: card.cover, to: { reference: card.reference } });
    else props.open(card);
  }
  function openFeed(card: FeedItem) {
    if (card.kind === "tracks") void action().run(() => playFeedTrack(props.core, card));
    else if (card.kind === "entries") openEntry(card.item);
    else openCard(card.item);
  }
  function playFeed(card: FeedItem) {
    if (card.kind === "tracks") void action().run(() => playFeedTrack(props.core, card));
    else if (card.kind === "entries") playEntry(card.item);
    else if (card.item.reference) playEntry({ title: card.item.title, cover: card.item.cover, to: { reference: card.item.reference } });
    else openCard(card.item);
  }
  function more() {
    openEntry({ title: props.section.title, to: props.section.more });
  }

  return <View class={continued() ? "pt-[14px]" : hideHeading()
    ? "pt-(--mobile-hero-first-gap)" : props.first ? "" : "pt-6"}>
    <If when={!continued() && !hideHeading()}>
      <ShelfHeading title={props.section.title} more={props.section.more ? more : undefined} />
    </If>
    <If when={!!props.section.feed}>
      <EditorialFeedRow items={props.section.feed!} layout={props.section.feedLayout ?? "spotlight"}
        width={props.width} playingKey={props.playingKey} busy={action().busy()}
        open={openFeed} play={playFeed} />
    </If>
    <If when={!props.section.feed && props.section.kind === "entries"}>
      <DiscoverEntries entries={props.section.entries} width={props.width} fallbackCover={props.fallbackCover}
        open={openEntry} play={playEntry} busy={action().busy()}
        onActiveCover={props.first ? props.onHeroCover : undefined} />
    </If>
    <If when={!props.section.feed && props.section.kind === "tracks"}>
      <DiscoverTracks tracks={props.section.items} width={props.width} playingKey={props.playingKey} isPlaying={props.isPlaying}
        busy={action().busy()} variant={props.section.trackVariant}
        play={index => {
          const track = props.section.items[index];
          if (track && props.playingKey === trackKey(track)) {
            void action().run(() => props.core.player.toggle());
            return;
          }
          void action().run(() => props.core.player.play(props.section.items, index));
        }} />
    </If>
    <If when={!props.section.feed && props.section.kind !== "tracks" && props.section.kind !== "entries"}>
      <CardShelf kind={props.section.kind} cards={props.section.items} busy={action().busy()} open={openCard} play={playCard} />
    </If>
    <If when={hideHeading() && !!props.section.more}>
      <View class="min-h-(--mobile-touch-target) items-end justify-center px-(--mobile-page-inset)"><ShelfMore title={props.section.title} open={more} /></View>
    </If>
    <If when={!!action().error()}>
      <Text role="alert" class="px-(--mobile-page-inset) text-destructive" style={{ fontSize: token("mobile-body-size") }}>{action().error()}</Text>
    </If>
  </View>;
}

/** Reserves the hero stage and song geometry while the first page loads. */
export function DiscoverSkeleton() {
  return <View accessibilityLabel="正在加载推荐" class="overflow-hidden pt-(--mobile-hero-first-gap)">
    <View class="px-(--mobile-page-inset)">
      <View class="w-full h-[208px] rounded-[20px] bg-muted" />
    </View>
    <View class="ml-(--mobile-page-inset) mr-9 mt-6 rounded-[20px] bg-mobile-group-surface py-1.5">
      <Each of={[0, 1, 2]}>{() => <View class="px-3.5"><TrackRowSkeleton /></View>}</Each>
    </View>
  </View>;
}
