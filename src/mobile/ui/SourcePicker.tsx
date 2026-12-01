import { Image, List, signal, token, View, windowSize } from "nsh";
import { Popover } from "nsh/base";
import { Choice } from "./kit";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";

type Source = { id: string; title: string; logo?: string };

function PickerFace(props: { source: Source; disabled: boolean }) {
  return <View role="button" focusable={!props.disabled} accessibilityState={{ disabled: props.disabled }}
    hitSlop={(token("mobile-touch-target") - token("mobile-source-button-size")) / 2}
    accessibilityLabel={`切换音乐来源，当前：${props.source.title}`}
    class={`size-(--mobile-source-button-size) rounded-full p-(--mobile-source-button-inset) bg-mobile-search-surface items-center justify-center ${focus}`}>
    <If when={!!props.source.logo}><Image src={props.source.logo!} class="size-full rounded-full" style={{ objectFit: "cover" }} /></If>
    <If when={!props.source.logo}><Icon name="radio" class="size-(--mobile-source-button-icon)" /></If>
  </View>;
}

/** Anchors the full source list to the logo at the end of the search row. */
export function SourcePicker(props: {
  sources: readonly Source[]; current: Source; onSelect: (id: string) => void;
}) {
  const open = signal(false);
  return <View class="shrink-0">
    <If when={props.sources.length === 1}><PickerFace source={props.current} disabled /></If>
    <If when={props.sources.length > 1}>
      <Popover open={open()} onOpenChange={e => open.set(e.open)} align="end" margin={token("mobile-page-inset")}
        popupClass="rounded-(--mobile-group-radius) p-(--mobile-label-gap) bg-mobile-group-surface"
        trigger={<PickerFace source={props.current} disabled={false} />}>
        <List role="menu" each={props.sources} keyExtractor={s => s.id} estimatedItemSize={token("mobile-touch-target")}
          style={{ width: Math.min(token("mobile-source-menu-width"), windowSize().width - 2 * token("mobile-page-inset")) - 2 * token("mobile-label-gap"),
            height: Math.min(props.sources.length * token("mobile-touch-target"), windowSize().height / 2) }}>
          {source => <Choice source title={source().title} logo={source().logo} selected={source().id === props.current.id}
            onPress={() => { open.set(false); props.onSelect(source().id); }} />}
        </List>
      </Popover>
    </If>
  </View>;
}
