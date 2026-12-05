import { createAnimatedValue, effect, reduceMotion, Scroll, signal, Text, token, View, type Bounds } from "nsh";
import { Button } from "nsh/base";
import { entityFallbackIcon, entityMetadata, entitySubtitle, stripHighlight, type SearchKind } from "../../state/search";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { MobileCard } from "../tabs";
import { ShelfCover } from "./ShelfCover";
import { resultText } from "./TrackRow";

/** Each supported type owns an intrinsic-width tab. The marker moves with the horizontal content. */
export function SearchTypes(props: {
  types: readonly { id: SearchKind; label: string }[]; kind: SearchKind; select: (kind: SearchKind) => void;
}) {
  const centers = signal(new Map<SearchKind, number>()), position = createAnimatedValue(0);
  let positioned = false;
  function measure(kind: SearchKind, bounds: Bounds) {
    const center = bounds.origin.x + bounds.size.width / 2;
    if (centers().get(kind) !== center) centers.set(new Map(centers()).set(kind, center));
  }
  effect(() => {
    const center = centers().get(props.kind);
    if (center === undefined) return;
    const target = center - token("mobile-search-indicator-width") / 2;
    if (positioned && !reduceMotion()) void position.timing(target, { duration: 200, easing: "easeOut" });
    else position.set(target);
    positioned = true;
  });
  return <Scroll horizontal scrollbar={false} class="shrink-0 h-(--mobile-search-tabs-height)"
    contentClass="px-(--mobile-page-inset)">
    <View role="tablist" class="flex-row items-center h-(--mobile-search-tabs-height) gap-(--mobile-search-tabs-gap)">
      <Each of={props.types} key={t => t.id}>{t =>
        <Button role="tab" selected={props.kind === t().id} accessibilityLabel={t().label} onPress={() => props.select(t().id)}
          onLayout={e => measure(t().id, e.bounds)} hitSlop={{ left: 8, right: 8, top: 2, bottom: 2 }}
          class={`h-full justify-center active:opacity-60 ${focus}`}>
          <Text class={props.kind === t().id ? "text-foreground font-semibold" : "text-muted-foreground"}
            style={{ fontSize: token("mobile-search-text-size") }}>{t().label}</Text>
        </Button>}
      </Each>
      <View class="absolute left-0 bottom-(--mobile-search-indicator-bottom) w-(--mobile-search-indicator-width) h-(--mobile-search-indicator-height) rounded-full bg-primary pointer-events-none"
        style={{ opacity: centers().has(props.kind) ? 1 : 0, transform: [{ translateX: position }] }} />
    </View>
  </Scroll>;
}

type EntityResult = MobileCard & { track_count?: number; extra?: { followers?: number; followerCount?: number } };

/** Non-track results open the same source detail route as cards on the discovery page. */
export function SearchEntityRow(props: { entity: EntityResult; kind: SearchKind; keyword: string; open: (card: MobileCard) => void }) {
  function subtitle() {
    const entity = props.entity;
    if (props.kind === "artist") {
      const followers = entity.extra?.followers ?? entity.extra?.followerCount;
      const meta = [entityMetadata(entity), followers == null ? "" : `${followers} 位粉丝`].filter(Boolean).join(" · ");
      if (meta) return meta;
    }
    return stripHighlight(entitySubtitle(entity, props.kind));
  }
  return <Button class={`h-(--mobile-track-height) flex-row items-center gap-(--mobile-card-gap) active:opacity-60 ${focus}`}
    disabled={!props.entity.reference} accessibilityLabel={stripHighlight(props.entity.title)}
    onPress={() => props.open({ ...props.entity, title: stripHighlight(props.entity.title) })}>
    <ShelfCover src={props.entity.cover} fallback={entityFallbackIcon(props.kind)}
      class={`size-(--mobile-track-cover-size) ${props.kind === "artist" ? "rounded-full" : "rounded-(--radius-inset)"}`} />
    <View class="flex-1 min-w-0 gap-(--mobile-track-text-gap)">
      <Text class="font-medium text-foreground" style={{ fontSize: token("mobile-track-title-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>
        {resultText(props.entity.title, props.keyword)}
      </Text>
      <If when={!!subtitle()}><Text class="text-muted-foreground" style={{ fontSize: token("mobile-shelf-caption-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>{subtitle()}</Text></If>
    </View>
    <View class="w-(--mobile-touch-target) items-center"><Icon name="right" class="size-(--mobile-header-icon-size)" color="muted-foreground" /></View>
  </Button>;
}
