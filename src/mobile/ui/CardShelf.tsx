import { List, Text, token } from "nsh";
import { Button } from "nsh/base";
import { focus } from "../../ui/Button";
import type { MobileCard } from "../tabs";
import { ShelfCover } from "./ShelfCover";

/** A virtualized horizontal shelf for source entities. */
export function CardShelf(props: { kind: string; cards: MobileCard[]; open: (item: MobileCard) => void }) {
  const showTitle = () => props.kind !== "toplists";
  return <List horizontal scrollbar={false} each={props.cards} keyExtractor={item => JSON.stringify(item.reference)}
    estimatedItemSize={token("mobile-shelf-cover-size")} class="shrink-0"
    style={{ height: token("mobile-shelf-cover-size") + (showTitle() ? token("mobile-shelf-caption-gap") + 2 * token("mobile-shelf-caption-line") : 0) }}
    contentClass="px-(--mobile-page-inset) gap-(--mobile-card-gap)">
    {card => <Button accessibilityLabel={card().title} onPress={() => props.open(card())}
      class={`w-(--mobile-shelf-cover-size) items-stretch gap-(--mobile-shelf-caption-gap) active:opacity-60 ${focus}`}>
      <ShelfCover src={card().cover} class={props.kind === "artists"
        ? "size-(--mobile-shelf-cover-size) rounded-full" : "size-(--mobile-shelf-cover-size) rounded-(--radius-panel)"} />
      <If when={showTitle()}><Text class="text-foreground" style={{ fontSize: token("mobile-shelf-caption-size"),
        lineHeight: token("mobile-shelf-caption-line"), numberOfLines: 2, textOverflow: "ellipsis" }}>{card().title}</Text></If>
    </Button>}
  </List>;
}
