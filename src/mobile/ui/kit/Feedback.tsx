import { Scroll, Text, View, windowSize } from "nsh";
import { Dialog } from "nsh/base";
import { Button } from "./Controls";

/** Empty and failed lists share readable spacing and expose recovery at the point of failure. */
export function ListMessage(p: { title: string; note?: string; retry?: () => void }) {
  return <View class="px-(--mobile-page-inset) py-6 items-center gap-2">
    <Text role={p.retry ? "alert" : "text"} class={p.retry ? "text-center text-destructive" : "text-center text-muted-foreground"}>{p.title}</Text>
    <If when={!!p.note}><Text class="text-center text-xs text-muted-foreground">{p.note}</Text></If>
    <If when={!!p.retry}><Button title="重试" onPress={() => p.retry!()} /></If>
  </View>;
}

/** Confirms a single action in a content-sized modal and keeps service errors visible. */
export function ConfirmDialog(p: { open: boolean; title: string; note: string; confirm: string; busy?: boolean; close: () => void; accept: () => void; danger?: boolean }) {
  return <Dialog open={p.open} role="alertdialog" accessibilityLabel={p.title} accessibilityDescription={p.note}
    animation="fade" closeOnEscape={!p.busy} closeOnBackdropPress={!p.busy}
    onOpenChange={e => { if (!e.open && !p.busy) p.close(); }}
    backdropClass="bg-mobile-kit-backdrop" class="m-auto rounded-(--radius-surface) bg-mobile-group-surface p-5 gap-3"
    style={{ width: Math.min(360, windowSize().width - 40) }}>
    <Text role="header" class="text-lg font-semibold text-foreground">{p.title}</Text>
    <Scroll style={{ maxHeight: windowSize().height * 0.4 }}>
      <Text class="text-sm text-muted-foreground">{p.note}</Text>
    </Scroll>
    <View class="flex-row justify-end gap-2">
      <Button title="取消" variant="secondary" disabled={p.busy} onPress={p.close} />
      <Button title={p.confirm} variant={p.danger === false ? "primary" : "danger"} disabled={p.busy} onPress={p.accept} />
    </View>
  </Dialog>;
}
