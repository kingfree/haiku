import { List, pixelRatio, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { artistCredit } from "../../state/home";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobileCard } from "../tabs";
import { coverElevation, ShelfCover } from "./ShelfCover";

type ShelfCard = MobileCard & {
  creator?: string;
  subtitle?: string;
  artists?: (string | { name: string })[];
  trackCount?: number;
  track_count?: number;
};

const COVER_SIZE = 144;
const ARTIST_SIZE = 106;
const CARD_GAP = 12;

function cardSubtext(card: ShelfCard): string {
  if (Array.isArray(card.artists) && card.artists.length) return artistCredit(card.artists);
  if (card.creator) return card.creator;
  if (card.subtitle) return card.subtitle;
  const count = card.trackCount ?? card.track_count;
  if (typeof count === "number" && count > 0) return `${count} 首`;
  return "";
}

/** A virtualized horizontal shelf of sculpted entity covers or circular artist portraits. */
export function CardShelf(props: {
  kind: string; cards: ShelfCard[]; busy?: boolean;
  open: (item: MobileCard) => void;
  play?: (item: MobileCard) => void;
}) {
  const isArtists = () => props.kind === "artists";
  const showTitle = () => props.kind !== "toplists";
  const hasSub = () => showTitle() && !isArtists() && props.cards.some(card => !!cardSubtext(card));
  const size = () => isArtists() ? ARTIST_SIZE : COVER_SIZE;
  const playable = (card: ShelfCard) => !!props.play && !isArtists() && !!card.reference;

  return <List horizontal scrollbar={false} each={props.cards} keyExtractor={item => JSON.stringify(item.reference ?? item.title)}
    estimatedItemSize={size() + CARD_GAP} class="shrink-0"
    style={{ height: size() + (showTitle() ? (hasSub() ? 48 : 32) : 12) }}
    contentStyle={{ paddingLeft: token("mobile-page-inset"), paddingRight: token("mobile-page-inset"), paddingTop: 4, gap: CARD_GAP }}>
    {card => {
      const sub = () => cardSubtext(card());
      return <View class="relative shrink-0" style={{ width: size() }}>
        <Button accessibilityLabel={card().title} onPress={() => props.open(card())}
          class={`w-full items-stretch gap-2 active:opacity-70 ${focus}`}>
          <View class={isArtists() ? "rounded-full" : "rounded-[18px]"}
            style={{ width: size(), height: size(), ...coverElevation() }}>
            <ShelfCover src={card().cover} fallback={isArtists() ? "user" : "music"}
              class={`absolute inset-0 ${isArtists() ? "rounded-full" : "rounded-[18px]"}`} />
            <View class={`absolute inset-0 pointer-events-none ${isArtists() ? "rounded-full" : "rounded-[18px]"}`}
              style={{ borderWidth: 1 / pixelRatio(), borderColor: isArtists() ? token("border") : token("mobile-hero-edge") }} />
          </View>
          <If when={showTitle()}>
            <View class={isArtists() ? "items-center px-1" : "gap-0.5 px-0.5"}>
              <Text class={`text-muted-foreground ${isArtists() ? "text-center" : ""}`}
                style={{ fontSize: 12, lineHeight: 16, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {card().title}
              </Text>
              <If when={!isArtists() && !!sub()}>
                <Text class="text-muted-foreground opacity-80" style={{ fontSize: 11, lineHeight: 14, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {sub()}
                </Text>
              </If>
            </View>
          </If>
        </Button>
        <If when={playable(card())}>
          <Button accessibilityLabel={`播放${card().title}`} disabled={props.busy}
            onPress={() => { Haptics.impact("light"); props.play!(card()); }}
            hitSlop={6}
            class={`absolute right-2 size-[30px] rounded-full items-center justify-center active:opacity-65 disabled:opacity-40 ${focus}`}
            style={{
              top: size() - 38,
              backgroundColor: "#1412127a",
              borderWidth: 1 / pixelRatio(),
              borderColor: "#ffffff4d",
            }}>
            <Icon name="play" color="cover-foreground" class="size-3.5" />
          </Button>
        </If>
      </View>;
    }}
  </List>;
}
