import { mount, signal, View } from "nsh";
import { Button } from "../../ui/Button";
import { ToastOutlet } from "../../ui/Toaster";
import { AutomationDialog } from "../AutomationDialog";
import type { PluginsState, SourceRecord, SourceTask } from "../../state/plugins";

/** Test entry: the automation dialog over a fake core whose one task claims once. */
function Fixture() {
  let claimed = false;
  const listeners = new Set<(e: unknown) => void>();
  let tasks: SourceTask[] = [{
    id: "claim-free-time", title: "自动领取免费听时", description: "每次启动 Haiku 时检查并领取喜马拉雅极速版免费听时",
    scheduleText: "每次启动时", startup: true, enabled: true, running: false, failures: 0,
    lastRun: Date.now() - 60000, lastStatus: "succeeded", lastMessage: "已领取免费听时 30 分钟", lastTrigger: "startup",
  }, {
    id: "daily", title: "每日签到", description: "每天早上签到", scheduleText: "每天 08:30",
    startup: false, enabled: false, running: false, failures: 0,
  }];
  const core = {
    sources: {
      tasks: async () => tasks,
      setTaskEnabled: async (_: string, id: string, on: boolean) =>
        (tasks = tasks.map((t) => t.id === id ? { ...t, enabled: on } : t)),
      runTask: async (_: string, id: string) => {
        const message = claimed ? null : "已领取免费听时 30 分钟";
        claimed = true;
        tasks = tasks.map((t) => t.id === id ? { ...t, lastRun: Date.now(), lastStatus: "succeeded", lastMessage: message, lastTrigger: "manual" } : t);
        return { status: "succeeded", message };
      },
    },
    plugins: { onAutomation: (cb: (e: unknown) => void) => { listeners.add(cb); return () => listeners.delete(cb); } },
  };
  const state = { core: () => core } as unknown as PluginsState;
  const source = { sourceId: "zsakvo.plugin-2a6dec", pluginId: "zsakvo.plugin-2a6dec", enabled: true, user: { name: "听友289887807" } } as SourceRecord;
  const open = signal<SourceRecord | null>(null);
  return <View class="flex-1 p-4">
    <Button testID="open" label="自动化…" onPress={() => open.set(source)} />
    <AutomationDialog state={state} source={open()} pkg={{ name: "喜马拉雅" } as any} onClose={() => open.set(null)} />
    <ToastOutlet root />
  </View>;
}
mount(Fixture);
