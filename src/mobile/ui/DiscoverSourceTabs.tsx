import { computed, Image, signal, Text, token, View } from "nsh";
import { Button, Menu, MenuItem } from "nsh/base";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { glassSurface } from "./glassSurface";

type Source = { id: string; title: string; logo?: string };
const iconSize = "size-(--mobile-header-icon-size) shrink-0";

function SourceIcon(props: { source: Source; color: "foreground" | "muted-foreground" | "primary"; dim?: boolean }) {
  return <Image src={props.source.logo || "asset:/ui/icons/antenna.svg"} class={`${iconSize} rounded-sm`}
    style={{ opacity: props.dim ? 0.75 : 1, tintColor: props.source.logo ? undefined : token(props.color) }} />;
}

/** Fits discovery sources to the measured row and keeps the remaining choices in its menu. */
export function DiscoverSourceTabs(props: {
  sources: readonly Source[]; selected: string; onSelect: (id: string) => void;
}) {
  const rowWidth = signal(0);
  const widths = signal<Record<string, number>>({});
  const visibleCount = computed(() => {
    const available = rowWidth();
    const gap = token("mobile-source-tabs-gap"), more = token("mobile-source-more-size");
    const measured = widths();
    let used = 0, withMenu = 0;
    for (const [index, source] of props.sources.entries()) {
      const width = measured[source.id];
      if (width === undefined || available === 0) return null;
      used += width + (index ? gap : 0);
      if (used > available) return withMenu;
      if (used + gap + more <= available) withMenu = index + 1;
    }
    return props.sources.length;
  });
  const overflow = computed(() => props.sources.slice(visibleCount() ?? props.sources.length));
  const selectedInMenu = () => overflow().some(source => source.id === props.selected);
  const tabHitInset = () => (token("mobile-touch-target") - token("mobile-source-tabs-height")) / 2;
  const moreHitInset = () => (token("mobile-touch-target") - token("mobile-source-more-size")) / 2;
  function measure(id: string, width: number) {
    if (width > 0 && widths()[id] !== width) widths.set({ ...widths(), [id]: width });
  }

  return <View class="flex-row h-(--mobile-source-tabs-height) items-center gap-(--mobile-source-tabs-gap)" style={{ pointerEvents: "box-none" }}
    onLayout={e => rowWidth.set(e.bounds.size.width)}>
    {/* Hidden tabs keep their intrinsic widths so renames and resizes can bring them back. */}
    <View role="tablist" accessibilityLabel="发现来源" style={{ pointerEvents: "box-none" }}
      class="flex-1 min-w-0 flex-row gap-(--mobile-source-tabs-gap)">
      <Each of={props.sources} key={s => s.id}>{(source, index) => {
        const visible = () => index() < (visibleCount() ?? 0);
        const selected = () => source().id === props.selected;
        return <Button role="tab" accessibilityLabel={source().title} selected={selected()}
          class={`shrink-0 min-w-(--mobile-touch-target) h-(--mobile-source-tabs-height) flex-row items-center gap-(--mobile-label-gap) active:opacity-75 ${focus}`}
          hitSlop={{ top: tabHitInset(), bottom: tabHitInset() }}
          style={{ visibility: visible() ? "visible" : "hidden", pointerEvents: visible() ? "auto" : "none" }}
          onLayout={e => measure(source().id, e.bounds.size.width)} onPress={() => props.onSelect(source().id)}>
          <SourceIcon source={source()} color={selected() ? "foreground" : "muted-foreground"} dim={!selected()} />
          <Text class={selected() ? "font-bold text-foreground" : "font-medium text-muted-foreground"}
            style={{ numberOfLines: 1, fontSize: token(selected() ? "mobile-source-selected-size" : "mobile-header-text-size") }}>
            {source().title}
          </Text>
        </Button>;
      }}</Each>
    </View>
    <If when={overflow().length > 0}>
      <Menu class="shrink-0" align="end" margin={token("mobile-page-inset")}
        popupClass="rounded-(--radius-surface) p-(--mobile-label-gap)"
        popupStyle={{ ...glassSurface(), width: Math.min(rowWidth(), token("mobile-source-menu-width")) }}
        trigger={<View role="button" focusable accessibilityLabel="更多音乐来源"
          class={`size-(--mobile-source-more-size) items-center justify-center active:opacity-75 ${focus}`}
          hitSlop={moreHitInset()}>
          <Icon name="more" class={iconSize} color={selectedInMenu() ? "primary" : "muted-foreground"} />
        </View>}>
        <Each of={overflow()} key={s => s.id}>{source =>
          <MenuItem role="menuitemradio" accessibilityLabel={source().title} checked={source().id === props.selected}
            class={`min-h-(--mobile-touch-target) flex-row items-center px-(--mobile-card-gap) gap-(--mobile-label-gap) rounded-full checked:bg-mobile-glass-pill active:opacity-75 ${focus}`}
            onSelect={() => props.onSelect(source().id)}>
            <SourceIcon source={source()} color={source().id === props.selected ? "primary" : "foreground"} />
            <Text class={source().id === props.selected ? "font-medium text-primary" : "font-medium text-foreground"}
              style={{ numberOfLines: 1, textOverflow: "ellipsis", flexShrink: 1 }}>{source().title}</Text>
            <If when={source().id === props.selected}><Icon name="check" class={`${iconSize} ml-auto`} color="primary" /></If>
          </MenuItem>
        }</Each>
      </Menu>
    </If>
  </View>;
}
