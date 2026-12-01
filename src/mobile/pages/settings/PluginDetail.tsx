import { Clipboard, computed, createAnimatedValue, effect, Image, signal, Text, View } from "nsh";
import { Button as Pressable } from "nsh/base";
import { deletePlugin, sourceTasks } from "../../../state/pluginSettings";
import { isSignedInSource, type PluginDescriptor, type PluginsState, type SourceRecord } from "../../../state/plugins";
import { Icon } from "../../../ui/Icon";
import { Button, ConfirmSheet, Group, GroupScroll, NavBar, navBarHeight, OptionSheet, Row, SelectRow } from "../../ui/kit";
import { capabilityLabels, methods, PluginFields } from "./Plugins";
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
  const titleOpacity = scroll.interpolate({ inputRange: [40, 80], outputRange: [0, 1], extrapolate: "clamp" });
  const capabilities = computed(() => capabilityLabels(p.pkg.capabilities));
  const sources = computed(() => state.value().sources.filter(s => s.pluginId === p.pkg.id));
  const accounts = computed(() => sources().filter(s => isSignedInSource(s, !!p.pkg.authMethods.length)));
  const expanded = signal(false), choosing = signal(false), removing = signal(false), logout = signal<SourceRecord | null>(null);
  const selected = signal(p.route.source), edits = signal<Record<string, string>>({});
  const source = computed(() => accounts().find(s => s.sourceId === selected()) ?? accounts()[0]);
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
  return <><GroupScroll scroll={scroll} top={navBarHeight() + 8} bottom={p.bottom}>
    <View class="gap-6"><View class="mx-3 gap-3">
      <View class="flex-row items-center gap-4">
        <View class="size-16 rounded-2xl border-border overflow-hidden items-center justify-center" style={{ borderWidth: 0.5 }}>
          <If when={!!p.pkg.logo} else={<Icon name="plug" class="size-8" />}><Image src={p.pkg.logo!} class="size-full" style={{ objectFit: "cover" }} /></If>
        </View>
        <View class="flex-1 min-w-0 gap-1"><Text role="header" class="text-xl font-semibold text-foreground" style={line}>{p.pkg.name}</Text>
          <Text class="text-xs text-muted-foreground" style={line}>{[p.pkg.author, "v" + p.pkg.version].filter(Boolean).join(" · ")}</Text></View>
      </View>
      <If when={!!capabilities().length}><View class="flex-row flex-wrap gap-1.5"><Each of={capabilities()} key={label => label}>{label =>
        <View class="h-6 px-2.5 rounded-full bg-mobile-group-surface justify-center"><Text class="text-muted-foreground" style={{ fontSize: 11 }}>{label()}</Text></View>}
      </Each></View></If>
      <If when={!!p.pkg.description}><Pressable class="active:opacity-60" onPress={() => expanded.set(!expanded())}>
        <Text class="text-muted-foreground" style={{ fontSize: 13, lineHeight: 19, numberOfLines: expanded() ? 0 : 3, textOverflow: "ellipsis" }}>{p.pkg.description}</Text>
      </Pressable></If>
    </View>
    <Group><Row first title="启用" checked={p.pkg.enabled} disabled={state.busy()} toggle={on => void state.run(c => c.plugins.setPackageEnabled(p.pkg.id, on))} /></Group></View>

    <View class="gap-(--mobile-group-gap)" style={{ opacity: p.pkg.enabled ? 1 : 0.4, pointerEvents: p.pkg.enabled ? "auto" : "none" }}
      accessibilityElementsHidden={!p.pkg.enabled}>
      <If when={!!accounts().length || !!p.pkg.authMethods.length || !!p.pkg.connection}><Group title="账户">
        <Each of={accounts()} key={s => s.sourceId}>{s =>
          <View class="flex-row items-center gap-3 px-3 py-3">
            <View class="size-9 rounded-full overflow-hidden bg-mobile-chip-surface justify-center items-center">
              <If when={!!s().user?.avatar} else={<Icon name="user" />}><Image class="size-full" src={s().user!.avatar!} style={{ objectFit: "cover" }} /></If></View>
            <View class="flex-1 min-w-0 gap-0.5"><Text class="text-sm font-medium text-foreground" style={line}>{s().user?.name || s().displayName || p.pkg.name}</Text>
              <Text class="text-xs text-muted-foreground">{p.pkg.connection ? "已连接" : "已登录"}</Text></View>
            <Pressable class="h-11 min-w-11 justify-center items-end active:opacity-60" disabled={!p.pkg.enabled || state.busy()} onPress={() => logout.set(s())}>
              <Text class="text-sm text-destructive">{p.pkg.connection ? "移除" : "退出"}</Text></Pressable></View>}</Each>
        <If when={!accounts().length}><View class="p-3 gap-3"><Text class="text-sm text-muted-foreground">{p.pkg.connection ? "填写下方参数以连接音乐库。" : "尚未登录此插件。"}</Text>
          <If when={!p.pkg.connection}><Button title="登录" variant="primary" disabled={!p.pkg.enabled} onPress={() => choosing.set(true)} /></If>
        </View></If>
        <If when={!!accounts().length && !!p.pkg.connection}><Button title="添加连接" disabled={!p.pkg.enabled} onPress={() => p.open("login", "添加连接", p.pkg.id)} /></If>
      </Group></If>
      <If when={Object.keys(fields()).length > 0}><Group title="参数" note={dirty() && missingSecrets() ? "保存前请重新输入已隐藏的凭据。" : undefined}>
        <If when={accounts().length > 1}><SelectRow first title="连接" value={source()?.sourceId} disabled={dirty() || !p.pkg.enabled}
          items={accounts().map(s => ({ value: s.sourceId, title: s.displayName || s.sourceId }))} choose={selected.set} /></If>
        <PluginFields fields={fields()} values={values()} redacted={redacted()} disabled={!p.pkg.enabled || state.busy()}
          locked={source() ? p.pkg.connection?.identity : undefined} change={edit} />
      </Group></If>
      <If when={!!p.pkg.tasks?.length}><Each of={sources()} key={s => s.sourceId}>{s =>
        <Tasks state={state} source={s()} pkg={p.pkg} multiple={sources().length > 1} />}</Each></If>
      <Group title="信息"><View class="min-h-(--mobile-row-height) flex-row items-center gap-3 p-3" onLongPress={() => void Clipboard.writeText(p.pkg.id)}
        accessibilityActions={[{ name: "copy", label: "复制插件 ID" }]} onAccessibilityAction={() => void Clipboard.writeText(p.pkg.id)}>
        <Text class="text-sm text-foreground">插件 ID</Text><Text class="flex-1 text-right text-muted-foreground"
          style={{ fontSize: 13, numberOfLines: 1, textOverflow: "ellipsis-middle" }}>{p.pkg.id}</Text></View>
        <Button title="导出插件…" disabled={!p.pkg.enabled || state.busy()} onPress={() => void state.run(() => exportPlugin(p, p.pkg.id))} /></Group>
      <If when={!p.pkg.builtin}><Group><Button title="删除插件" variant="destructiveText" disabled={!p.pkg.enabled} onPress={() => removing.set(true)} /></Group></If>
    </View>
    <If when={!!state.error()}><Text class="text-destructive">{state.error()}</Text></If>
  </GroupScroll>
  <NavBar title={p.pkg.name} scroll={scroll} titleOpacity={titleOpacity} back={p.back} action={p.pkg.enabled && dirty() ? "保存" : undefined}
    actionDisabled={state.busy() || missingSecrets()} onAction={() => void save()} />
  <OptionSheet title="登录方式" open={choosing()} value="" items={p.pkg.authMethods.map(value => ({ value, title: methods[value] || value }))}
    close={() => choosing.set(false)} choose={login} />
  <ConfirmSheet open={removing()} title="删除插件？" note="插件及其所有来源实例将从本机删除。" confirm="删除插件" busy={state.busy()} close={() => removing.set(false)}
    accept={() => void state.run(async c => { await deletePlugin(state, c, p.pkg.id); p.back(); })} />
  <ConfirmSheet open={!!logout()} title={p.pkg.connection ? "移除连接？" : "退出登录？"} note={logout()?.user?.name || logout()?.displayName || p.pkg.name}
    confirm={p.pkg.connection ? "移除" : "退出"} busy={state.busy()} close={() => logout.set(null)}
    accept={() => void state.run(async c => { const id = logout()!.sourceId; if (p.pkg.connection) await c.sources.remove(id); else await c.sources.logout(id); edits.set({}); logout.set(null); })} /></>;
}

/** A restored detail route follows the installed package through snapshot updates. */
export function Plugin(p: PageProps) {
  const pkg = () => p.plugins.value().packages.find(x => x.id === p.route.id);
  return <If when={!!pkg()} else={<NavBar scroll={createAnimatedValue(0)} title={p.route.title} back={p.back} />}><Detail {...p} pkg={pkg()!} /></If>;
}
