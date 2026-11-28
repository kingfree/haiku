import { effect, signal, Text, View, type JSX } from "nsh";
import { Button as BaseButton, Tooltip as BaseTooltip } from "nsh/base";
import { focus } from "./Button";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";
import { popupSurface } from "./Surfaces";

/** Dialog title row: 16pt semibold title, optional trailing controls, and a close icon button. */
export function DialogHeader(props: { title: string; onClose?: () => void; children?: JSX.Element }) {
  return <View class="flex-row items-center gap-2">
    <Text role="header" class="flex-1 min-w-0 text-base font-semibold text-foreground"
      style={{ numberOfLines: 1 }}>{props.title}</Text>
    {props.children}
    <If when={!!props.onClose}>
      <IconButton icon="close" label="关闭" onPress={() => props.onClose?.()} />
    </If>
  </View>;
}

/** Errors folded into a warning icon; pressing it toggles a tooltip listing them. */
export function ErrorHint(props: { messages: string[]; label?: string }) {
  const open = signal(false);
  effect(() => { if (!props.messages.length) open.set(false); });
  return <If when={props.messages.length > 0}>
    <BaseButton accessibilityLabel={props.label ?? "查看错误"} selected={open()}
      onPress={() => open.set(!open())}
      tooltip={<BaseTooltip open={open()} delay={Infinity} placement="bottom"
        class={`${popupSurface} max-w-80 gap-1 px-2 py-1.5`}>
        <Each of={props.messages} key={(_, i) => i}>{message =>
          <Text class="text-xs text-popover-foreground">{message()}</Text>
        }</Each>
      </BaseTooltip>}
      class={`size-5 items-center justify-center rounded-(--radius-inset) active:opacity-60 ${focus}`}>
      <Icon name="warning" class="size-4" color="destructive" />
    </BaseButton>
  </If>;
}
