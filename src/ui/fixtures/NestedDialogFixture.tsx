import { mount, Scroll, signal, Text, View } from "nsh";
import { Button } from "../Button";
import { ActionMenu, Dialog } from "../Surfaces";

let mounts = 0;
const mounted = signal(0);

/** Owns its inner dialog state, as PluginsSettings owns `automating`. */
function Panel() {
  mounts += 1;
  queueMicrotask(() => mounted.set(mounts));
  const inner = signal(false), login = signal(false);
  return <View class="gap-2">
    <Each of={Array.from({ length: 40 }, (_, i) => i)} key={(i) => i}>{(i) => <Text>{`行 ${i()}`}</Text>}</Each>
    <ActionMenu label="账号" items={[{ label: "自动化…", onSelect: () => inner.set(true) }]} />
    <Button testID="login" label="登录…" onPress={() => login.set(true)} />
    <Dialog open={inner()} onOpenChange={(e) => inner.set(e.open)} class="w-96 gap-4 p-5">
      <If when={inner()}><Text>内层弹窗</Text></If>
    </Dialog>
    <Dialog open={login()} onOpenChange={(e) => login.set(e.open)} class="w-96 gap-4 p-5">
      <If when={login()}><Text>登录弹窗</Text></If>
    </Dialog>
  </View>;
}

/** Test entry: a Dialog with a scrolling panel (as Settings is) whose menu opens a second Dialog. */
function Fixture() {
  const outer = signal(true);
  return <View class="flex-1 p-4">
    <Dialog open={outer()} onOpenChange={(e) => outer.set(e.open)} class="w-160 gap-4 p-5">
      <Text>{`面板挂载 ${mounted()} 次`}</Text>
      <Scroll testID="settings-scroll" class="h-96"><Panel /></Scroll>
    </Dialog>
  </View>;
}
mount(Fixture);
