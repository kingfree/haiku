import { Clipboard, computed, createAnimatedValue, effect, Image, pixelRatio, safeArea, signal, Text, token, View } from "nsh";
import { Button as Pressable } from "nsh/base";
import { deletePlugin, sourceTasks } from "../../../state/pluginSettings";
import { isSignedInSource, type PluginDescriptor, type PluginsState, type SourceRecord } from "../../../state/plugins";
import { toast } from "../../../state/toasts";
import { focus } from "../../../ui/Button";
import { Icon, type IconName } from "../../../ui/Icon";
import { ActionMenu, Button, ConfirmDialog, Group, GroupScroll, NavBar, navBarHeight, Row, SelectRow, Sheet } from "../../ui/kit";
import { capabilityLabels, Login, methods, PluginFields } from "./Plugins";
import { exportPlugin } from "./system";
import type { PageProps } from "./context";

const line = { numberOfLines: 1, textOverflow: "ellipsis" } as const;

function Hairline(p: { inset?: number }) {
  return <View style={{ marginLeft: p.inset ?? 14, height: 1 / pixelRatio(), backgroundColor: token("border") }} />;
}

function SheetHeader(p: { title: string; subtitle?: string; logo?: string; close: () => void }) {
  return <View class="flex-row items-center gap-3 px-0.5 pb-1">
    <If when={p.logo !== undefined}>
      <View class="size-9 shrink-0 rounded-xl bg-mobile-search-surface items-center justify-center overflow-hidden"
        style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
        <If when={!!p.logo} else={<Icon name="plug" class="size-4.5" color="muted-foreground" />}>
          <Image src={p.logo!} class="size-full" style={{ objectFit: "contain" }} />
        </If>
      </View>
    </If>
    <View class="flex-1 min-w-0 gap-0.5">
      <Text role="header" class="text-base font-semibold text-foreground" style={line}>{p.title}</Text>
      <If when={!!p.subtitle}><Text class="text-xs text-muted-foreground" style={line}>{p.subtitle}</Text></If>
    </View>
    <Pressable accessibilityLabel={`关闭${p.title}`} onPress={p.close} hitSlop={6}
      class={`size-8 shrink-0 rounded-full bg-mobile-search-surface items-center justify-center active:opacity-60 ${focus}`}
      style={{ borderWidth: 1 / pixelRatio(), borderColor: token("border") }}>
      <Icon name="close" class="size-3.5" color="muted-foreground" />
    </Pressable>
  </View>;
}

function SheetActionRow(p: {
  title: string; icon: IconName; destructive?: boolean; chevron?: boolean; disabled?: boolean; onPress: () => void;
}) {
  const tint = () => p.destructive ? token("destructive") : token("foreground");
  const iconBg = () => p.destructive ? token("destructive").slice(0, 7) + "1a" : token("background");
  return <Pressable accessibilityLabel={p.title} disabled={p.disabled} onPress={p.onPress}
    class={`min-h-[50px] px-3.5 flex-row items-center gap-3 active:opacity-60 disabled:opacity-40 ${focus}`}>
    <View class="size-8 shrink-0 rounded-[10px] items-center justify-center" style={{ backgroundColor: iconBg() }}>
      <Icon name={p.icon} class="size-4" tint={tint()} />
    </View>
    <Text class="flex-1 text-[15px] font-medium" style={{ color: tint(), ...line }}>{p.title}</Text>
    <If when={!!p.chevron}><Icon name="right" class="size-3.5 opacity-50" color="muted-foreground" /></If>
  </Pressable>;
}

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
  async function copyId() {
    await Clipboard.writeText(p.pkg.id);
    toast.show({ title: "已复制插件 ID", tone: "success" });
  }
  const titleOpacity = computed(() => scroll.interpolate({ inputRange: [28, 68], outputRange: [0, 1], extrapolate: "clamp" }));
  const status = computed(() => {
    if (!p.pkg.enabled) return { label: "已停用", connected: false };
    if (accounts().length > 0) return { label: p.pkg.connection ? "已连接" : "已登录", connected: true };
    if (p.pkg.connection || p.pkg.authMethods.length) return { label: p.pkg.connection ? "未连接" : "未登录", connected: false };
    return { label: "已启用", connected: true };
  });
  const meta = () => [`v${p.pkg.version}`, p.pkg.author, p.pkg.builtin ? "内置" : null].filter(Boolean).join(" · ");
  const hasRichManage = () => accounts().length > 0 || (!!p.pkg.tasks?.length && !!taskSource());
  const manageDetent = computed(() => hasRichManage()
    ? "large" as const
    : { height: (p.pkg.builtin ? 396 : 454) + safeArea().bottom });
  const needsConnectionSection = () => p.pkg.enabled && (!!p.pkg.connection || !!p.pkg.authMethods.length || accounts().length > 0);
  const cardStyle = () => ({ borderWidth: 1 / pixelRatio(), borderColor: token("border") });

  return <View class="flex-1 bg-background">
    <GroupScroll scroll={scroll} top={navBarHeight() + token("mobile-settings-top")} bottom={p.bottom}>
      <View class="gap-3.5 px-1">
        <View class="flex-row items-center gap-3.5">
          <View class="size-(--mobile-identity-size) shrink-0 rounded-2xl bg-mobile-group-surface overflow-hidden items-center justify-center"
            style={cardStyle()}>
            <If when={!!p.pkg.logo} else={<Icon name="plug" class="size-7" color="muted-foreground" />}>
              <Image src={p.pkg.logo!} class="size-full" style={{ objectFit: "contain" }} />
            </If>
          </View>
          <View class="flex-1 min-w-0 gap-1">
            <View class="flex-row items-center gap-2">
              <Text role="header" class="shrink text-xl font-semibold text-foreground" style={line}>{p.pkg.name}</Text>
              <View class="shrink-0 h-5 px-2 rounded-full flex-row items-center gap-1"
                style={{ backgroundColor: status().connected ? token("success").slice(0, 7) + "1f" : token("mobile-group-surface") }}>
                <View class="size-1.5 rounded-full" style={{ backgroundColor: status().connected ? token("success") : token("muted-foreground") }} />
                <Text class="font-medium" style={{ fontSize: 11, color: status().connected ? token("success") : token("muted-foreground") }}>
                  {status().label}
                </Text>
              </View>
            </View>
            <Text class="text-xs text-muted-foreground" style={line}>{meta()}</Text>
          </View>
        </View>
        <If when={!!p.pkg.description}>
          <Text class="text-xs text-muted-foreground" style={{ lineHeight: 18 }}>{p.pkg.description}</Text>
        </If>
        <If when={!!capabilities().length}>
          <View class="flex-row flex-wrap gap-1.5">
            <Each of={capabilities()} key={label => label}>{label =>
              <View class="h-6 px-2.5 rounded-full bg-mobile-group-surface justify-center" style={cardStyle()}>
                <Text class="text-muted-foreground" style={{ fontSize: 11 }}>{label()}</Text>
              </View>
            }</Each>
          </View>
        </If>
      </View>

      <Group title="插件">
        <Row first title="启用" checked={p.pkg.enabled} disabled={state.busy()}
          toggle={on => void state.run(c => c.plugins.setPackageEnabled(p.pkg.id, on))} />
      </Group>

      <If when={needsConnectionSection()}>
        <Group title={p.pkg.connection ? "音乐库连接" : "账户"}>
          <If when={accounts().length > 0} else={
            <View class="px-4 py-5 items-center gap-3">
              <View class="size-10 rounded-full bg-background items-center justify-center" style={cardStyle()}>
                <Icon name={p.pkg.connection ? "plug" : "user"} class="size-4.5" color="muted-foreground" />
              </View>
              <Text class="text-center text-xs text-muted-foreground" style={{ lineHeight: 18 }}>
                {p.pkg.connection ? "填写服务器地址与账户凭据即可连接音乐库" : "登录账户以获取歌单与完整收听能力"}
              </Text>
              <View class="w-full mt-0.5">
                <If when={!!p.pkg.connection} else={
                  <If when={p.pkg.authMethods.length > 1} else={<Button pill variant="primary" title="登录" onPress={() => login(p.pkg.authMethods[0])} />}>
                    <ActionMenu title="选择登录方式" items={p.pkg.authMethods.map(value => ({ value, title: methods[value] || value }))} onSelect={login} />
                  </If>
                }>
                  <Button pill variant="primary" title="连接音乐库" onPress={() => connecting.set(true)} />
                </If>
              </View>
            </View>
          }>
            <Each of={accounts()} key={s => s.sourceId}>{(record, i) =>
              <Row first={!i()} title={record().displayName || record().user?.name || record().sourceId}
                value={p.pkg.connection ? "已连接" : "已登录"}
                onPress={() => { selected.set(record().sourceId); managing.set(true); }} />
            }</Each>
            <If when={!!p.pkg.connection}>
              <Hairline />
              <Button title="添加连接" onPress={() => connecting.set(true)} />
            </If>
          </If>
        </Group>
      </If>

      <If when={!!state.error()}><Text class="px-1 text-xs text-destructive">{state.error()}</Text></If>
    </GroupScroll>

    <NavBar title={p.pkg.name} titleOpacity={titleOpacity()} scroll={scroll} back={p.back}
      action={p.pkg.enabled ? "管理" : undefined} onAction={() => managing.set(true)} />

    <Sheet fixedDetent={manageDetent()} open={managing()} title="管理插件" customHeading hideCancel
      surfaceColor={token("background")} close={() => managing.set(false)}>
      <View class="gap-4">
        <SheetHeader title="管理插件" subtitle={`${p.pkg.name} · v${p.pkg.version}`} logo={p.pkg.logo ?? ""} close={() => managing.set(false)} />

        <If when={!!accounts().length}>
          <View class="gap-1.5">
            <Text class="px-1 text-xs font-medium text-muted-foreground">{p.pkg.connection ? "音乐库" : "账户"}</Text>
            <View class="rounded-2xl bg-mobile-search-surface overflow-hidden" style={cardStyle()}>
              <SelectRow first title={p.pkg.connection ? "当前连接" : "当前账户"} value={sourceId()} disabled={dirty()}
                items={accounts().map(s => ({ value: s.sourceId, title: s.displayName || s.user?.name || s.sourceId }))} choose={selected.set} />
              <Hairline />
              <SheetActionRow title={p.pkg.connection ? "移除连接" : "退出登录"} icon="trash" destructive
                onPress={() => logout.set(source()!)} />
            </View>
          </View>
        </If>

        <If when={!!accounts().length && Object.keys(fields()).length > 0}>
          <View class="gap-1.5">
            <Text class="px-1 text-xs font-medium text-muted-foreground">连接参数</Text>
            <View class="rounded-2xl bg-mobile-search-surface overflow-hidden pb-1" style={cardStyle()}>
              <PluginFields fields={fields()} values={values()} redacted={redacted()} disabled={!p.pkg.enabled || state.busy()}
                locked={p.pkg.connection?.identity} change={edit} />
              <View class="px-3 pt-2 pb-1">
                <Button pill variant="primary" title="保存参数" disabled={state.busy() || !dirty() || missingSecrets()} onPress={() => void save()} />
              </View>
            </View>
            <If when={dirty() && missingSecrets()}>
              <Text class="px-1 text-xs text-muted-foreground">保存前请重新输入已隐藏的凭据。</Text>
            </If>
          </View>
        </If>

        <If when={!!p.pkg.tasks?.length && !!taskSource()}>
          <If when={sources().length > 1}>
            <View class="rounded-2xl bg-mobile-search-surface overflow-hidden" style={cardStyle()}>
              <SelectRow first title="任务来源" value={taskSource()!.sourceId}
                items={sources().map(s => ({ value: s.sourceId, title: s.displayName || s.sourceId }))} choose={taskSourceId.set} />
            </View>
          </If>
          <Tasks state={state} source={taskSource()!} pkg={p.pkg} multiple={sources().length > 1} />
        </If>

        <View class="gap-1.5">
          <Text class="px-1 text-xs font-medium text-muted-foreground">插件信息</Text>
          <View class="rounded-2xl bg-mobile-search-surface overflow-hidden" style={cardStyle()}>
            <If when={!!p.pkg.author}>
              <View class="min-h-11 px-3.5 flex-row items-center justify-between gap-3">
                <Text class="text-sm text-foreground">作者</Text>
                <Text class="text-sm text-muted-foreground" style={line}>{p.pkg.author}</Text>
              </View>
              <Hairline />
            </If>
            <Pressable accessibilityLabel={`复制插件 ID，${p.pkg.id}`} onPress={() => void copyId()}
              class={`min-h-11 px-3.5 flex-row items-center justify-between gap-3 active:opacity-60 ${focus}`}>
              <Text class="text-sm text-foreground">插件 ID</Text>
              <Text class="flex-1 text-right text-xs font-mono text-muted-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
                {p.pkg.id}
              </Text>
            </Pressable>
            <If when={!!capabilities().length || !!p.pkg.description}>
              <Hairline />
              <View class="px-3.5 py-3 gap-2.5">
                <If when={!!capabilities().length}>
                  <View class="flex-row flex-wrap gap-1.5">
                    <Each of={capabilities()} key={label => label}>{label =>
                      <View class="h-6 px-2.5 rounded-full bg-background justify-center" style={cardStyle()}>
                        <Text class="text-muted-foreground" style={{ fontSize: 11 }}>{label()}</Text>
                      </View>
                    }</Each>
                  </View>
                </If>
                <If when={!!p.pkg.description}>
                  <Pressable class="active:opacity-60" onPress={() => expanded.set(!expanded())}>
                    <Text class="text-xs text-muted-foreground" style={{ lineHeight: 18, numberOfLines: expanded() ? 0 : 3, textOverflow: "ellipsis" }}>
                      {p.pkg.description}
                    </Text>
                  </Pressable>
                </If>
              </View>
            </If>
          </View>
        </View>

        <View class="rounded-2xl bg-mobile-search-surface overflow-hidden" style={cardStyle()}>
          <SheetActionRow title="导出插件" icon="download" chevron disabled={!p.pkg.enabled || state.busy()}
            onPress={() => void state.run(() => exportPlugin(p, p.pkg.id))} />
          <If when={!p.pkg.builtin}>
            <Hairline inset={56} />
            <SheetActionRow title="删除插件" icon="trash" destructive disabled={!p.pkg.enabled}
              onPress={() => removing.set(true)} />
          </If>
        </View>

        <If when={!!state.error()}><Text class="px-1 text-xs text-destructive">{state.error()}</Text></If>
      </View>
    </Sheet>

    <Sheet fixedDetent="large" open={connecting()} title="连接音乐库" customHeading hideCancel
      surfaceColor={token("background")} close={() => connecting.set(false)}>
      <View class="gap-3">
        <SheetHeader title="连接音乐库" subtitle={p.pkg.name} logo={p.pkg.logo ?? ""} close={() => connecting.set(false)} />
        <If when={connecting()}><Login {...p} back={() => connecting.set(false)} /></If>
        <If when={!!state.error()}><Text class="px-1 text-xs text-destructive">{state.error()}</Text></If>
      </View>
    </Sheet>

    <ConfirmDialog open={removing()} title="删除插件？" note="插件及其所有来源实例将从本机删除。" confirm="删除插件" busy={state.busy()} close={() => removing.set(false)}
      accept={() => void state.run(async c => { await deletePlugin(state, c, p.pkg.id); p.back(); })} />
    <ConfirmDialog open={!!logout()} title={p.pkg.connection ? "移除连接？" : "退出登录？"} note={logout()?.user?.name || logout()?.displayName || p.pkg.name}
      confirm={p.pkg.connection ? "移除" : "退出"} busy={state.busy()} close={() => logout.set(null)}
      accept={() => void state.run(async c => { const id = logout()!.sourceId; if (p.pkg.connection) await c.sources.remove(id); else await c.sources.logout(id); edits.set({}); logout.set(null); })} />
  </View>;
}

/** A restored detail route follows the installed package through snapshot updates. */
export function Plugin(p: PageProps) {
  const pkg = () => p.plugins.value().packages.find(x => x.id === p.route.id);
  return <If when={!!pkg()} else={<NavBar scroll={createAnimatedValue(0)} title={p.route.title} back={p.back} />}><Detail {...p} pkg={pkg()!} /></If>;
}
