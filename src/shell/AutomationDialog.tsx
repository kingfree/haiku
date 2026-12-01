import { sourceTasks } from "../state/pluginSettings";
import { Text, token, View } from "nsh";
import { Button } from "../ui/Button";
import { DialogHeader } from "../ui/DialogHeader";
import { SettingDivider, SettingSwitch } from "../ui/SettingsControls";
import { Dialog } from "../ui/Surfaces";
import type { PluginDescriptor, PluginsState, SourceRecord, SourceTask } from "../state/plugins";

const statusLabel: Record<string, string> = {
  succeeded: "成功", failed: "失败", skipped: "已跳过", cancelled: "已取消",
};

/** "今天 08:41", "昨天 21:03", "11-28 08:30", or with the year when it differs. */
function when(ms: number): string {
  const date = new Date(ms), now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86400000);
  if (days === 0) return `今天 ${time}`;
  if (days === 1) return `昨天 ${time}`;
  const md = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return date.getFullYear() === now.getFullYear() ? `${md} ${time}` : `${date.getFullYear()}-${md} ${time}`;
}

function lastRunText(task: SourceTask): string {
  if (task.running) return "正在运行…";
  if (!task.lastRun) return "尚未运行";
  const trigger = task.lastTrigger === "manual" ? "手动" : task.lastTrigger === "startup" ? "启动时" : "";
  let text = `上次：${when(task.lastRun)}${trigger ? `（${trigger}）` : ""} ${statusLabel[task.lastStatus ?? ""] ?? ""}`;
  if (task.lastMessage) text += ` · ${task.lastMessage}`;
  else if (task.lastStatus === "succeeded") text += " · 无需处理";
  return text;
}

function TaskRow(props: {
  task: () => SourceTask; busy: boolean;
  onToggle: (enabled: boolean) => void; onRun: () => void;
}) {
  const t = () => props.task();
  const failedTone = () => t().lastStatus === "failed" ? "text-destructive" : "text-muted-foreground";
  return <View testID={`task-${t().id}`} class="gap-1.5 py-3">
    <View class="flex-row items-center gap-3">
      <View class="flex-1 min-w-0 gap-0.5">
        <Text class="font-medium text-foreground" style={{ fontSize: token("control-text-size") }}>{t().title}</Text>
        <Text class="text-xs text-muted-foreground">
          {t().startup ? t().scheduleText : `${t().scheduleText} · 定时运行暂未支持，可手动运行`}
        </Text>
      </View>
      <SettingSwitch label={`${t().title} 开关`} hideLabel checked={t().enabled} disabled={props.busy}
        onChange={props.onToggle} />
    </View>
    <Text class="text-xs text-muted-foreground">{t().description}</Text>
    <View class="flex-row items-center gap-2">
      <Text testID={`task-${t().id}-last`} class={`flex-1 min-w-0 text-xs ${failedTone()}`} style={{ numberOfLines: 2 }}>
        {lastRunText(t())}
        {!t().enabled && t().failures >= 3 ? " · 已因连续失败自动关闭" : ""}
      </Text>
      <Button label="立即运行" size="sm" loading={t().running} onPress={props.onRun}
        accessibilityLabel={`立即运行 ${t().title}`} />
    </View>
  </View>;
}

/** Account chip → 自动化…: a source's declared tasks, their switches and last runs. */
export function AutomationDialog(props: {
  state: PluginsState; source: SourceRecord | null; pkg?: PluginDescriptor; onClose: () => void;
}) {
  const { tasks, error, toggling, toggle, run } = sourceTasks(props);
  const account = () => props.source?.user?.name || props.source?.displayName;
  return <Dialog open={!!props.source} onOpenChange={(e) => { if (!e.open) props.onClose(); }} class="w-104 gap-2 p-5">
    <If when={!!props.source}>
      <DialogHeader title={["自动化", props.pkg?.name, account()].filter(Boolean).join(" · ")} onClose={props.onClose} />
      <If when={!!error()}><Text class="text-xs text-destructive">{error()}</Text></If>
      <View testID="automation-tasks">
        <Each of={tasks()} key={(task) => task.id}>{(task, index) => <>
          <If when={index() > 0}><SettingDivider /></If>
          <TaskRow task={task} busy={toggling()} onToggle={(on) => void toggle(task(), on)} onRun={() => run(task())} />
        </>}</Each>
      </View>
      <Text class="text-xs text-muted-foreground">任务仅在 Haiku 运行时，以你登录的账号身份在后台执行。</Text>
    </If>
  </Dialog>;
}
