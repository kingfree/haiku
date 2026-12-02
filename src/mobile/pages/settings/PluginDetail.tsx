import { Clipboard, computed, createAnimatedValue, effect, Image, signal, Text, View } from "nsh";
import { Button as Pressable } from "nsh/base";
import { deletePlugin, sourceTasks } from "../../../state/pluginSettings";
import { isSignedInSource, type PluginDescriptor, type PluginsState, type SourceRecord } from "../../../state/plugins";
import { Icon } from "../../../ui/Icon";
import { ActionMenu, Button, ConfirmDialog, Group, SettingsList, NavBar, Row, SelectRow, Sheet } from "../../ui/kit";
import { capabilityLabels, Login, methods, PluginFields } from "./Plugins";
import { exportPlugin } from "./system";
import type { PageProps } from "./context";

const line = { numberOfLines: 1, textOverflow: "ellipsis" } as const;

function Tasks(p: { state: PluginsState; source: SourceRecord; pkg: PluginDescriptor; multiple: boolean }) {
  const tasks = sourceTasks({ state: p.state, get source() { return p.source; }, get pkg() { return p.pkg; } });
  return <If when={!!tasks.tasks().length || !!tasks.error()}><Group
    title={p.multiple ? `后台任务 · ${p.source.displayName || p.source.sourceId}` : "后台任务"} note={tasks.error()}>
    <Each of={tasks.tasks()} key={task => task.id}>{(task, index) => <Row first={!index()} title={task().title} note={task().scheduleText}
      checked={task().enabled} disabled={!p.pkg.enabled || tasks.toggling()} toggle={on => void tasks.toggle(task(), on)} />}</Each>
  </Group></If>;
}

function Detail(p: PageProps & { pkg: PluginDescriptor }) {
  const state = p.plugins, scroll = createAnimatedValue(0);
  const connecting = signal(false), managing = signal(false);
  const capabilities = computed(() => capabilityLabels(p.pkg.capabilities));
  const sources = computed(() => state.value().sources.filter(s => s.pluginId === p.pkg.id));
  const accounts = computed(() => sources().filter(s => isSignedInSource(s, !!p.pkg.authMethods.length)));
  const expanded = signal(false), removing = signal(false), logout = signal<SourceRecord | null>(null);
  const selected = signal(p.route.source), edits = signal<Record<string, string>>({});
  const source = computed(() => accounts().find(s => s.sourceId === selected()) ?? accounts()[0]);
  const taskSourceId = signal("");
  const taskSource = computed(() => sources().find(s => s.sourceId === taskSourceId()) ?? sources()[0]);
  const sourceId = computed(() => source()?.sourceId);
  effect(() => { sourceId(); edits.set({}); });
  const fields = () => p.pkg.connection?.fields ?? {};
  const savedValue = (key: string) => {
    const value = source()?.connection?.[key];
    return value === "[REDACTED]" ? "" : value ?? String(fields()[key].value ?? "");
  };
  const values = computed(() => Object.fromEntries(Object.keys(fields()).map(key => [key, edits()[key] ?? savedValue(key)])));
  const dirty = () => Object.keys(edits()).length > 0;
  const redacted = () => Object.keys(fields()).filter(key => source()?.connection?.[key] === "[REDACTED]");
  const missingSecrets = () => redacted().some(key => !values()[key]);
  function edit(key: string, value: string) {
    const next = { ...edits() };
    if (value === savedValue(key)) delete next[key]; else next[key] = value;
    edits.set(next);
  }
  async function save() {
    await state.run(async c => {
      await c.sources.connect(p.pkg.id, values(), source()?.displayName);
      edits.set({});
    });
  }
  function login(method: string) {
    p.open("login", (methods[method] || method) + "登录", p.pkg.id, undefined, method);
  }
  const groups = computed(() => p.pkg.enabled && (p.pkg.connection || p.pkg.authMethods.length || accounts().length)
    ? [{ title: p.pkg.connection ? "音乐库连接" : "账户", items: accounts(), empty: p.pkg.connection ? "填写服务器信息即可连接音乐库。" : "尚未登录此插件。" }]
    : []);
  return <><SettingsList scroll={scroll} bottom={p.bottom} groups={groups()} id={s => s.sourceId}
    header={<View class="gap-(--mobile-group-gap)"><View class="mx-2 flex-row items-center gap-4">
      <View class="size-(--mobile-identity-size) rounded-xl overflow-hidden items-center justify-center">
        <If when={!!p.pkg.logo} else={<Icon name="plug" class="size-8" />}><Image src={p.pkg.logo!} class="size-full" style={{ objectFit: "contain" }} /></If></View>
      <View class="flex-1 min-w-0 gap-1"><Text role="header" class="text-xl font-semibold text-foreground" style={line}>{p.pkg.name}</Text>
        <Text class="text-xs text-muted-foreground" style={line}>v{p.pkg.version}</Text></View></View>
      <Group title="插件"><Row first title="启用" checked={p.pkg.enabled} disabled={state.busy()}
        toggle={on => void state.run(c => c.plugins.setPackageEnabled(p.pkg.id, on))} /></Group></View>}
    footer={<View><If when={p.pkg.enabled && (!!p.pkg.connection || !!p.pkg.authMethods.length && !accounts().length)}>
      <Group><If when={!!p.pkg.connection} else={
        <If when={p.pkg.authMethods.length > 1} else={<Button title="登录" onPress={() => login(p.pkg.authMethods[0])} />}>
          <ActionMenu title="登录" items={p.pkg.authMethods.map(value => ({ value, title: methods[value] || value }))} onSelect={login} />
        </If>}>
        <Button title={accounts().length ? "添加连接" : "连接音乐库"} onPress={() => connecting.set(true)} />
      </If></Group></If>
      <If when={!!state.error()}><Text class="text-destructive">{state.error()}</Text></If></View>}>
    {(record, i) => <Row first={!i()} title={record().displayName || record().user?.name || record().sourceId}
      value={p.pkg.connection ? "已连接" : "已登录"} />}</SettingsList>
    <NavBar title={p.pkg.name} scroll={scroll} back={p.back} action={p.pkg.enabled ? "管理" : undefined} onAction={() => managing.set(true)} />
    <If when={managing()}><Sheet fixedDetent="large" open title="管理插件" close={() => managing.set(false)}>
      <If when={!!accounts().length}><Group title="账户">
        <SelectRow first title={p.pkg.connection ? "音乐库" : "账户"} value={sourceId()} disabled={dirty()}
          items={accounts().map(s => ({ value: s.sourceId, title: s.displayName || s.user?.name || s.sourceId }))} choose={selected.set} />
        <Button title={p.pkg.connection ? "移除连接…" : "退出登录…"} variant="destructiveText" onPress={() => logout.set(source()!)} />
      </Group></If>
      <If when={!!accounts().length && Object.keys(fields()).length > 0}><Group title="参数" note={dirty() && missingSecrets() ? "保存前请重新输入已隐藏的凭据。" : undefined}>
        <PluginFields fields={fields()} values={values()} redacted={redacted()} disabled={!p.pkg.enabled || state.busy()}
          locked={p.pkg.connection?.identity} change={edit} />
        <Button title="保存参数" disabled={state.busy() || !dirty() || missingSecrets()} onPress={() => void save()} />
      </Group></If>
      <If when={!!p.pkg.tasks?.length && !!taskSource()}>
        <If when={sources().length > 1}><SelectRow first title="任务来源" value={taskSource()!.sourceId}
          items={sources().map(s => ({ value: s.sourceId, title: s.displayName || s.sourceId }))} choose={taskSourceId.set} /></If>
        <Tasks state={state} source={taskSource()!} pkg={p.pkg} multiple={sources().length > 1} /></If>
      <Group title="信息"><If when={!!p.pkg.author}><Row first title="作者" value={p.pkg.author} /></If><View class="p-3 gap-2">
      <If when={!!capabilities().length}><View class="flex-row flex-wrap gap-1.5"><Each of={capabilities()} key={label => label}>{label =>
        <View class="h-6 px-2.5 rounded-full bg-mobile-group-surface justify-center"><Text class="text-muted-foreground" style={{ fontSize: 11 }}>{label()}</Text></View>}
      </Each></View></If>
      <If when={!!p.pkg.description}><Pressable class="active:opacity-60" onPress={() => expanded.set(!expanded())}>
        <Text class="text-muted-foreground" style={{ fontSize: 13, lineHeight: 19, numberOfLines: expanded() ? 0 : 3, textOverflow: "ellipsis" }}>{p.pkg.description}</Text>
      </Pressable></If>
      </View><View class="min-h-(--mobile-row-height) flex-row items-center gap-3 p-3" onLongPress={() => void Clipboard.writeText(p.pkg.id)}
        accessibilityActions={[{ name: "copy", label: "复制插件 ID" }]} onAccessibilityAction={() => void Clipboard.writeText(p.pkg.id)}>
        <Text class="text-sm text-foreground">插件 ID</Text><Text class="flex-1 text-right text-muted-foreground"
          style={{ fontSize: 13, numberOfLines: 1, textOverflow: "ellipsis-middle" }}>{p.pkg.id}</Text></View>
        <Button title="导出插件…" disabled={!p.pkg.enabled || state.busy()} onPress={() => void state.run(() => exportPlugin(p, p.pkg.id))} /></Group>
      <If when={!p.pkg.builtin}><Group><Button title="删除插件" variant="destructiveText" disabled={!p.pkg.enabled} onPress={() => removing.set(true)} /></Group></If>
      <If when={!!state.error()}><Text class="text-destructive">{state.error()}</Text></If>
    </Sheet></If>
  <If when={connecting()}><Sheet fixedDetent="large" open title="连接音乐库" close={() => connecting.set(false)}>
    <Login {...p} back={() => connecting.set(false)} />
    <If when={!!state.error()}><Text class="text-destructive">{state.error()}</Text></If>
  </Sheet></If>
  <ConfirmDialog open={removing()} title="删除插件？" note="插件及其所有来源实例将从本机删除。" confirm="删除插件" busy={state.busy()} close={() => removing.set(false)}
    accept={() => void state.run(async c => { await deletePlugin(state, c, p.pkg.id); p.back(); })} />
  <ConfirmDialog open={!!logout()} title={p.pkg.connection ? "移除连接？" : "退出登录？"} note={logout()?.user?.name || logout()?.displayName || p.pkg.name}
    confirm={p.pkg.connection ? "移除" : "退出"} busy={state.busy()} close={() => logout.set(null)}
    accept={() => void state.run(async c => { const id = logout()!.sourceId; if (p.pkg.connection) await c.sources.remove(id); else await c.sources.logout(id); edits.set({}); logout.set(null); })} /></>;
}

/** A restored detail route follows the installed package through snapshot updates. */
export function Plugin(p: PageProps) {
  const pkg = () => p.plugins.value().packages.find(x => x.id === p.route.id);
  return <If when={!!pkg()} else={<NavBar scroll={createAnimatedValue(0)} title={p.route.title} back={p.back} />}><Detail {...p} pkg={pkg()!} /></If>;
}
