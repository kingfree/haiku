import { mount, signal, View } from "nsh";
import { Button } from "../Button";
import { Dialog } from "../Surfaces";
import { ToastOutlet } from "../Toaster";
import { toast } from "../../state/toasts";

/** Test entry: a shell-root outlet plus a Dialog, to prove toasts render above the open modal. */
function Fixture() {
  const open = signal(false), pressed = signal(0);
  const show = (title: string) => toast.show({ id: "t", title, timeout: null,
    action: { label: "处理", onPress: () => pressed.update((n) => n + 1) } });
  return <View class="flex-1 gap-2 p-4">
    <Button testID="show" label="显示" onPress={() => show("外层提示")} />
    <Button testID="open" label="打开弹窗" onPress={() => open.set(true)} />
    <Button testID="pressed" label={`已处理 ${pressed()}`} onPress={() => {}} />
    <Dialog open={open()} onOpenChange={(e) => open.set(e.open)} class="w-96 gap-4 p-5">
      <Button testID="show-inner" label="弹窗内显示" onPress={() => show("弹窗内提示")} />
      <Button testID="close" label="关闭弹窗" onPress={() => open.set(false)} />
    </Dialog>
    <ToastOutlet root />
  </View>;
}
mount(Fixture);
