import { cleanup, Overlay, signal, Text, token, untracked, View } from "nsh";
import { Toast, ToastStack, type ToastEntry } from "nsh/base";
import { toast, toastView, type ToastData } from "../state/toasts";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { popupSurface } from "./Surfaces";

// NSH shows an overlay in the nearest modal around it, else the window root, so a
// single stack at the shell root sits under every open Dialog. Each open modal mounts
// an outlet; only the newest renders the stack. Toasts live in the store, so moving
// between outlets keeps their timers, and NSH does not announce a moved toast again.
const outlets = signal<number[]>([]);
let nextOutlet = 0;

function ToastIcon(props: { tone: ToastData["tone"] }) {
  return <>
    <If when={props.tone === "success"}><Icon name="check" small tint={token("success")} /></If>
    <If when={props.tone === "warning"}><Icon name="warning" small tint={token("warning")} /></If>
    <If when={props.tone === "error"}><Icon name="warning" small color="destructive" /></If>
    <If when={props.tone === "loading"}><Icon name="sync" small color="muted-foreground" /></If>
  </>;
}

function ToastCard(props: { entry: () => ToastEntry; mobile?: boolean }) {
  const data = () => props.entry().value as ToastData;
  return <Toast testID={`toast-${data().id}`} transitionStatus={props.entry().status}
    swipeDirection="right" onDismissRequest={() => toast.dismiss(data().id)}
    accessibilityLabel={[data().title, data().description].filter(Boolean).join("，")}
    class={`${props.mobile ? "rounded-(--mobile-group-radius) bg-foreground px-3 py-2" : popupSurface + " w-full px-3 py-2.5"} flex-row items-center gap-2.5 transition duration-200 ease-out`}
    startingClass="opacity-0 translate-y-2" endingClass="opacity-0" swipingClass="transition-none">
    <If when={!props.mobile && data().tone !== "info"}><View class="shrink-0"><ToastIcon tone={data().tone} /></View></If>
    <View class={props.mobile ? "min-w-0 shrink gap-0.5" : "flex-1 min-w-0 gap-0.5"}>
      <Text class={props.mobile ? "font-medium text-background" : "font-medium text-popover-foreground"} style={{ fontSize: token(props.mobile ? "mobile-shelf-caption-size" : "control-text-size"), numberOfLines: 2 }}>
        {data().title}
      </Text>
      <If when={!!data().description}>
        <Text class={props.mobile ? "text-xs text-background" : "text-xs text-muted-foreground"} style={{ numberOfLines: 3 }}>{data().description}</Text>
      </If>
    </View>
    <If when={!!data().actionLabel}>
      <Button label={data().actionLabel!} size="sm" class="shrink-0" onPress={() => toastView.act(data().id)} />
    </If>
  </Toast>;
}

/**
 * Where toasts render. Mount one at the shell root (`root`) and one inside every open
 * modal surface; the newest open outlet shows the stack, bottom center above the dock.
 */
export function ToastOutlet(props: { root?: boolean; mobile?: boolean; bottom?: number }) {
  const id = ++nextOutlet;
  // Register untracked: `update` reads `outlets`, and NSH tracks component bodies.
  // The root outlet stays at the bottom even when a modal opens in the same first render.
  untracked(() => outlets.update((list) => props.root ? [id, ...list] : [...list, id]));
  cleanup(() => untracked(() => outlets.update((list) => list.filter((other) => other !== id))));
  const top = () => outlets()[outlets().length - 1] === id;
  // Keep this outlet's tree fixed while it is mounted: an outlet in a Dialog sits beside the
  // Dialog's content, and mounting or unmounting a branch there (an `If` flipping when a
  // nested Dialog opens) made NSH rebuild that content, losing its state and scroll. Only
  // the entries move between outlets.
  return <Overlay class="absolute inset-x-0 bottom-(--toast-offset-bottom) items-center"
    style={{ pointerEvents: "box-none", bottom: props.bottom }}>
    <ToastStack testID={top() ? "toast-stack" : undefined} placement="bottomCenter" closeOnEscape={false}
      class="w-(--toast-width)" onExpandedChange={(event) => { if (top()) toastView.setPaused(event.expanded); }}>
      <Each of={top() ? toastView.entries() : []} key={(entry) => entry.id}>{(entry) => <ToastCard entry={entry} mobile={props.mobile} />}</Each>
    </ToastStack>
  </Overlay>;
}
