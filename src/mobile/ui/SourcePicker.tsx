import { colorScheme, Image, List, signal, Text, token, View, windowSize } from "nsh";
import { Choice } from "./kit";
import { GlassPopover } from "./GlassPopover";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";

type Source = { id: string; title: string; logo?: string };

function PickerFace(props: { source: Source; disabled: boolean; pill?: boolean }) {
  const dark = () => colorScheme() === "dark";
  if (props.pill) {
    return <View role="button" focusable={!props.disabled} accessibilityState={{ disabled: props.disabled }}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
      accessibilityLabel={`切换音乐来源，当前：${props.source.title}`}
      class={`h-8 pl-1.5 pr-2.5 rounded-full flex-row items-center gap-1.5 active:opacity-65 ${focus}`}
      style={{
        backgroundColor: dark() ? "#ffffff1f" : "#ffffff7a",
        borderWidth: 1,
        borderColor: dark() ? "#ffffff36" : "#ffffffcc",
        boxShadow: [{ x: 0, y: 2, blur: 8, color: token("mobile-glass-shadow") }],
      }}>
      <View class="size-5 shrink-0 rounded-full overflow-hidden items-center justify-center bg-muted">
        <If when={!!props.source.logo}><Image src={props.source.logo!} class="size-full rounded-full" style={{ objectFit: "cover" }} /></If>
        <If when={!props.source.logo}><Icon name="radio" class="size-3" color="muted-foreground" /></If>
      </View>
      <Text class="max-w-[92px] text-xs font-medium text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>
        {props.source.title}
      </Text>
      <If when={!props.disabled}><Icon name="down" class="size-3 opacity-65" color="foreground" /></If>
    </View>;
  }
  return <View role="button" focusable={!props.disabled} accessibilityState={{ disabled: props.disabled }}
    hitSlop={(token("mobile-touch-target") - token("mobile-source-button-size")) / 2}
    accessibilityLabel={`切换音乐来源，当前：${props.source.title}`}
    class={`size-(--mobile-source-button-size) rounded-full p-(--mobile-source-button-inset) bg-mobile-search-surface items-center justify-center ${focus}`}>
    <If when={!!props.source.logo}><Image src={props.source.logo!} class="size-full rounded-full" style={{ objectFit: "cover" }} /></If>
    <If when={!props.source.logo}><Icon name="radio" class="size-(--mobile-source-button-icon)" /></If>
  </View>;
}

/** Anchors the full source list to the source pill or circular badge in the home header. */
export function SourcePicker(props: {
  sources: readonly Source[]; current: Source; pill?: boolean; onSelect: (id: string) => void;
}) {
  const open = signal(false);
  return <View class="shrink-0">
    <If when={props.sources.length === 1}><PickerFace source={props.current} disabled pill={props.pill} /></If>
    <If when={props.sources.length > 1}>
      <GlassPopover open={open()} onOpenChange={open.set}
        trigger={<PickerFace source={props.current} disabled={false} pill={props.pill} />}>
        <List role="menu" each={props.sources} keyExtractor={s => s.id} estimatedItemSize={token("mobile-touch-target")}
          style={{ width: Math.min(token("mobile-source-menu-width"), windowSize().width - 2 * token("mobile-page-inset")) - 2 * token("mobile-label-gap"),
            height: Math.min(props.sources.length * token("mobile-touch-target"), windowSize().height / 2) }}>
          {source => <Choice menu source title={source().title} logo={source().logo} selected={source().id === props.current.id}
            onPress={() => { open.set(false); props.onSelect(source().id); }} />}
        </List>
      </GlassPopover>
    </If>
  </View>;
}
