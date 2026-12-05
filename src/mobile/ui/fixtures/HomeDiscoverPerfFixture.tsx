import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { HomeEntry, HomeShelf } from "../../../state/home";
import { DiscoverEntries, heroPosterHeight } from "../DiscoverEntries";
import { createEditorialSections, editorialSectionRows } from "../DiscoverFeed";
import { glassSurface } from "../glassSurface";

function makeEntries(n: number): HomeEntry[] {
  const kinds = ["radio", "playlist", "album", "toplist", "playlist", "radio"];
  return Array.from({ length: n }, (_, i) => ({
    title: `海报入口 ${i + 1}`,
    to: { reference: { source: "demo", kind: kinds[i % kinds.length], id: `entry-${i + 1}` } },
  }));
}

function makeFeedShelves(): HomeShelf[] {
  return [
    { id: "hero", title: "快捷入口", kind: "entries", items: [], entries: makeEntries(3) },
    { id: "tracks-1", title: "精选单曲一", kind: "tracks", items: [{ source: "demo", id: "t1", title: "曲一", artists: ["甲"] }], entries: [] },
    { id: "tracks-2", title: "精选单曲二", kind: "tracks", items: [{ source: "demo", id: "t2", title: "曲二", artists: ["乙"] }], entries: [] },
    {
      id: "feed-1", title: "继续发现", kind: "playlists", layout: "feed", entries: [],
      items: Array.from({ length: 5 }, (_, i) => ({ title: `推荐单 ${i + 1}`, reference: { source: "demo", kind: "playlist", id: `p-${i}` } })),
    },
  ];
}

/** Headless fixture verifying hero poster dropdown, compact sizing, glass budget, and shelf virtualization. */
function Fixture() {
  const count = signal(3);
  const activeCover = signal("");
  const shelves = signal<HomeShelf[]>(makeFeedShelves());
  const sections = createEditorialSections(shelves);

  const tabGlass = glassSurface("tab");
  const floatingGlass = glassSurface("floating");
  const firstBatch = sections.rows();
  const appendedStable = signal("pending");

  function appendFeedPage() {
    const before = sections.rows();
    const nextShelf: HomeShelf = {
      id: "feed-2", title: "继续发现", kind: "playlists", layout: "feed", entries: [],
      items: [{ title: "续页单 6", reference: { source: "demo", kind: "playlist", id: "p-6" } }],
    };
    shelves.set([...shelves(), nextShelf]);
    const after = sections.rows();
    const retained = before.every((row, i) => after[i] === row);
    appendedStable.set(retained ? `stable:${after.length}` : "mutated");
  }

  const rows = () => editorialSectionRows(shelves());
  const trackVariants = () => rows().filter(r => r.kind === "tracks").map(r => r.trackVariant).join(",");
  const feedLayouts = () => rows().filter(r => !!r.feed).map(r => `${r.feedLayout}:${r.feed!.length}`).join(",");

  return <View class="flex-1 bg-background gap-3 pt-4">
    <View class="flex-row gap-2 px-4">
      <Button testID="count-1" onPress={() => count.set(1)}><Text>数量1</Text></Button>
      <Button testID="count-3" onPress={() => count.set(3)}><Text>数量3</Text></Button>
      <Button testID="count-6" onPress={() => count.set(6)}><Text>数量6</Text></Button>
      <Button testID="append-feed" onPress={appendFeedPage}><Text>续页</Text></Button>
    </View>
    <DiscoverEntries entries={makeEntries(count())} width={405} busy={false}
      open={() => {}} play={() => {}} onActiveCover={c => activeCover.set(c ?? "")} />
    <Text testID="diag-glass">{`tabBlur:${String(tabGlass.backdropFilter ?? "none")}|floatBlur:${String(Boolean(floatingGlass.backdropFilter))}`}</Text>
    <Text testID="diag-height">{`stageH:${heroPosterHeight(405 - 32)}`}</Text>
    <Text testID="diag-rows">{`total:${firstBatch.length}|tracks:${trackVariants()}|feed:${feedLayouts()}`}</Text>
    <Text testID="diag-append">{appendedStable()}</Text>
  </View>;
}

mount(Fixture);
