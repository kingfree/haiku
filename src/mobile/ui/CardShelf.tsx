import { List, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { focus } from "../../ui/Button";
import type { MobileCard } from "../tabs";
import { coverElevation, ShelfCover } from "./ShelfCover";

/** A virtualized horizontal shelf for source entities. */
export function CardShelf(props: { kind: string; cards: MobileCard[]; open: (item: MobileCard) => void }) {
  const showTitle = () => props.kind !== "toplists";
  const shape = () => props.kind === "artists" ? "rounded-full" : "rounded-(--mobile-shelf-card-radius)";
  return <List horizontal scrollbar={false} each={props.cards} keyExtractor={item => JSON.stringify(item.reference)}
    estimatedItemSize={token("mobile-shelf-cover-size")} class="shrink-0"
    style={{ height: token("mobile-shelf-cover-size") + (showTitle() ? token("mobile-shelf-caption-gap") + 2 * token("mobile-shelf-title-line") : 0) }}
    contentClass="px-(--mobile-page-inset) gap-(--mobile-card-gap)">
    {card => <Button accessibilityLabel={card().title} onPress={() => props.open(card())}
      class={`w-(--mobile-shelf-cover-size) items-stretch gap-(--mobile-shelf-caption-gap) active:opacity-60 ${focus}`}>
      <View class={`size-(--mobile-shelf-cover-size) ${shape()}`} style={coverElevation()}>
        <ShelfCover src={card().cover} class={`absolute inset-0 ${shape()}`} />
      </View>
      <If when={showTitle()}><Text class="font-medium text-foreground" style={{ fontSize: token("mobile-shelf-title-size"),
        lineHeight: token("mobile-shelf-title-line"), numberOfLines: 2, textOverflow: "ellipsis" }}>{card().title}</Text></If>
    </Button>}
  </List>;
}
