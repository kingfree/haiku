import { cleanup, Image, Overlay, signal, Text, token, untracked, View } from "nsh";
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
  const action = () => <If when={!!data().actionLabel}>
    <Button label={data().actionLabel!} size="sm" class="shrink-0" onPress={() => toastView.act(data().id)} />
  </If>;
  return <Toast testID={`toast-${data().id}`} transitionStatus={props.entry().status}
    swipeDirection="right" onDismissRequest={() => toast.dismiss(data().id)}
    accessibilityLabel={[data().title, data().description].filter(Boolean).join("，")}
    class={`${props.mobile ? "w-full items-center" : popupSurface + " w-full px-3 py-2.5 flex-row items-center gap-2.5"} transition duration-200 ease-out`}
    startingClass="opacity-0 translate-y-2" endingClass="opacity-0" swipingClass="transition-none">
    <If when={props.mobile} else={<>
      <If when={data().tone !== "info"}><View class="shrink-0"><ToastIcon tone={data().tone} /></View></If>
      <View class="flex-1 min-w-0 gap-0.5">
        <Text class="font-medium text-popover-foreground" style={{ fontSize: token("control-text-size"), numberOfLines: 2 }}>{data().title}</Text>
        <If when={!!data().description}><Text class="text-xs text-muted-foreground" style={{ numberOfLines: 3 }}>{data().description}</Text></If>
      </View>
      {action()}
    </>}>
      {/* Android's text toast: a content-sized pill led by the app icon, 16dp side padding, at least 48dp tall, 14sp text on the surface color. */}
      <View class="max-w-full min-h-(--mobile-toast-min-height) px-(--mobile-toast-inset) py-2 rounded-full bg-popover shadow-lg flex-row items-center gap-2.5">
        <Image src="asset:/ui/icon/toast.png" class="size-(--mobile-toast-icon-size) shrink-0 rounded-full" accessibilityElementsHidden />
        <View class="min-w-0 shrink">
          <Text class="text-popover-foreground" style={{ fontSize: token("mobile-toast-text-size"), numberOfLines: 2 }}>{data().title}</Text>
          <If when={!!data().description}><Text class="text-muted-foreground" style={{ fontSize: token("mobile-shelf-caption-size"), numberOfLines: 2 }}>{data().description}</Text></If>
        </View>
        {action()}
      </View>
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
      class={props.mobile ? "w-(--mobile-toast-max-width) max-w-full px-(--mobile-page-inset)" : "w-(--toast-width)"} onExpandedChange={(event) => { if (top()) toastView.setPaused(event.expanded); }}>
      <Each of={top() ? toastView.entries() : []} key={(entry) => entry.id}>{(entry) => <ToastCard entry={entry} mobile={props.mobile} />}</Each>
    </ToastStack>
  </Overlay>;
}
