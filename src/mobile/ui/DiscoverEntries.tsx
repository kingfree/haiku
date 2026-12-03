import { computed, List, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { playableEntryType, type HomeEntry } from "../../state/home";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { coverElevation, ShelfCover } from "./ShelfCover";

const entryKey = (entry: HomeEntry) => JSON.stringify(entry.to.reference);

/** Playable covers and shortcut pills keep their respective source order. */
export function DiscoverEntries(props: {
  entries: HomeEntry[]; fallbackCover?: string; busy: boolean;
  open: (entry: HomeEntry) => void; play: (entry: HomeEntry) => void;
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
  return <View class="gap-(--mobile-label-gap)">
    <Each of={runs()}>{run => <View><If when={run().cards}>
      <List horizontal scrollbar={false} each={run().entries} keyExtractor={entryKey}
        class="h-(--mobile-hero-height) shrink-0" estimatedItemSize={token("mobile-hero-width")}
        contentClass="px-(--mobile-page-inset) gap-(--mobile-card-gap)">
        {entry => <View class="relative w-(--mobile-hero-width) h-(--mobile-hero-height) rounded-(--mobile-hero-radius)" style={coverElevation(true)}>
          <View class="absolute inset-0 rounded-(--mobile-hero-radius) overflow-hidden">
            <ShelfCover src={entry().cover || props.fallbackCover} class="absolute inset-0" />
            <View class="absolute inset-x-0 top-0 pointer-events-none"
              style={{ height: "36%", backgroundImage: `linear-gradient(to bottom, ${token("cover-shade")}, ${token("transparent")})` }} />
            <View class="absolute inset-x-0 bottom-0 pointer-events-none"
              style={{ height: "72%", backgroundImage: `linear-gradient(to top, ${token("cover-shade")}, ${token("transparent")})` }} />
            <View class="absolute inset-0 rounded-(--mobile-hero-radius) pointer-events-none"
              style={{ borderWidth: 1, borderColor: token("mobile-hero-edge") }} />
          </View>
          <Button accessibilityLabel={entry().title} disabled={props.busy && entry().to.reference.kind === "radio"}
            onPress={() => props.open(entry())}
            class={`absolute inset-0 items-start justify-between p-(--mobile-hero-inset) active:opacity-60 ${focus}`}>
            <View class="h-(--mobile-hero-pill-height) px-(--mobile-hero-pill-inset) rounded-full items-center justify-center"
              style={{ backgroundColor: token("mobile-hero-pill"), backdropFilter: "blur(12px)" }}>
              <Text class="font-medium text-cover-foreground" style={{ fontSize: token("mobile-hero-label-size") }}>
                {playableEntryType(entry())}
              </Text>
            </View>
            <Text class="w-full font-semibold text-cover-foreground"
              style={{ fontSize: token("mobile-hero-title-size"), lineHeight: token("mobile-hero-title-line"), numberOfLines: 2, textOverflow: "ellipsis",
                paddingRight: token("mobile-hero-play-size") + token("mobile-card-gap") }}>{entry().title}</Text>
          </Button>
          <Button accessibilityLabel={`播放${entry().title}`} disabled={props.busy} onPress={() => props.play(entry())}
            hitSlop={(token("mobile-touch-target") - token("mobile-hero-play-size")) / 2}
            class={`absolute right-(--mobile-hero-play-inset) bottom-(--mobile-hero-play-inset) size-(--mobile-hero-play-size) rounded-full bg-cover-foreground items-center justify-center active:opacity-60 disabled:opacity-40 ${focus}`}
            style={coverElevation()}>
            <Icon name="play" tint={token("mobile-hero-play-icon")} class="size-(--mobile-hero-play-icon-size)" />
          </Button>
        </View>}
      </List>
    </If>
    <If when={!run().cards}>
      <List horizontal scrollbar={false} each={run().entries} keyExtractor={entryKey}
        class="h-(--mobile-touch-target) shrink-0" contentClass="px-(--mobile-page-inset) gap-(--mobile-shortcut-gap)">
        {entry => <Button accessibilityLabel={entry().title} onPress={() => props.open(entry())}
          class={`h-(--mobile-touch-target) min-w-(--mobile-touch-target) justify-center active:opacity-60 ${focus}`}>
          <View class="h-(--mobile-shortcut-height) rounded-full bg-muted px-(--mobile-shortcut-inset) items-center justify-center">
            <Text class="text-foreground" style={{ fontSize: token("mobile-body-size"), numberOfLines: 1 }}>{entry().title}</Text>
          </View>
        </Button>}
      </List>
    </If></View>}</Each>
  </View>;
}
