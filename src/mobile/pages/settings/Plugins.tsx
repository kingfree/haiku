import { computed, Image, signal, Text, View, WebView, type AnimatedValue } from "nsh";
import { pickPlugin, sourceLogin } from "../../../state/pluginSettings";
import { pluginConnectionGroups, sourcePackages, type PluginField } from "../../../state/plugins";
import { ActionMenu, Button, Group, NavBar, Row, Sheet, SettingsList, TextField, SelectRow } from "../../ui/kit";
import type { PageProps } from "./context";

const names: Record<string, string> = {
  home: "推荐", search: "搜索", lyrics: "歌词", radio: "电台", categories: "分类", toplist: "排行榜", program: "节目",
  track: "歌曲", album: "专辑", artist: "歌手", playlist: "歌单", library: "音乐库", scrape: "刮削", auth: "账户", me: "个人收藏",
};

/** Groups API methods by the capability the listener actually sees. */
export function capabilityLabels(capabilities: string[]) {
  const groups = new Set(capabilities.map(cap => cap === "track.lyrics" ? "lyrics" : cap.split(".")[0]));
  return Object.keys(names).filter(key => groups.has(key)).map(key => names[key]);
}

const importKinds = [
  { value: "url", title: "HTTPS URL" }, { value: "zip", title: "ZIP 文件" },
  { value: "typescript", title: "TypeScript 文件" }, { value: "directory", title: "本地目录" },
];

/** Package groups follow enabled state and the host's usable source instances. */
export function Plugins(p: PageProps & { scroll: AnimatedValue }) {
  const state = p.plugins;
  const enteringUrl = signal(false), url = signal("");
  function selectImport(kind: string) {
    if (kind === "url") {
      url.set("");
      state.error.set("");
      enteringUrl.set(true);
    } else {
      void state.run(c => pickPlugin(c, kind));
    }
  }
  const groups = computed(() => pluginConnectionGroups(state.value()));
  return <><SettingsList scroll={p.scroll} bottom={p.bottom} groups={groups()} id={r => r.pkg.id}
    footer={<View><If when={!sourcePackages(state.value()).length}><Group><Row first title="还没有插件" /></Group></If>
      <If when={!!state.error()}><Text class="mt-2 text-destructive">{state.error()}</Text></If></View>}>
    {(row, i) => <Row first={!i()} plugin logo={row().pkg.logo} fallbackIcon="plug" title={row().pkg.name} note={row().note}
      checked={row().pkg.enabled} disabled={state.busy()} toggle={on => void state.run(c => c.plugins.setPackageEnabled(row().pkg.id, on))}
      onPress={() => p.open("plugin", row().pkg.name, row().pkg.id)} />}</SettingsList>
    <NavBar title={p.route.title} back={p.back} scroll={p.scroll}
      trailing={<ActionMenu title="导入" trailing disabled={state.busy()} items={importKinds} onSelect={selectImport} />} />
    <Sheet open={enteringUrl()} title="从 HTTPS URL 导入" close={() => enteringUrl.set(false)}>
      <TextField inset={false} title="插件包地址" value={url()} change={url.set} placeholder="https://…" />
      <Button variant="primary" title="导入" disabled={state.busy() || !url().trim().startsWith("https://")}
        onPress={() => void state.run(async c => { await c.plugins.importPackage(url().trim()); enteringUrl.set(false); })} />
      <If when={!!state.error()}><Text class="text-destructive">{state.error()}</Text></If>
    </Sheet></>;
}

/** Login methods exposed by the host, in the plugin's declared order. */
export const methods: Record<string, string> = { cookie: "Cookie", password: "账号密码", sms: "手机号", qrcode: "扫码", web: "网页" };

/** Both login forms and saved connections use the plugin's declared field types. */
export function PluginFields(p: { fields: Record<string, PluginField>; values: Record<string, string>; locked?: string[];
  disabled?: boolean; redacted?: string[]; change: (key: string, value: string) => void }) {
  return <Each of={Object.entries(p.fields)} key={e => e[0]}>{(entry, i) => {
    const key = () => entry()[0], field = () => entry()[1];
    const value = () => p.values[key()] ?? String(field().value ?? "");
    const change = (next: string) => p.change(key(), next);
    return <If when={!p.locked?.includes(key())} else={<Row first={!i()} title={field().label} value={value()} />}>
      <If when={field().type === "boolean"}><Row first={!i()} title={field().label} checked={value() === "true"} disabled={p.disabled} toggle={v => change(String(v))} /></If>
      <If when={field().type === "select"}><SelectRow first={!i()} title={field().label} value={value()} disabled={p.disabled}
        items={(field().options ?? []).map(v => ({ value:v,title:v }))} choose={change} /></If>
      <If when={!["boolean","select"].includes(field().type)}><TextField title={field().label} value={value()} change={change} disabled={p.disabled}
        secret={field().type === "secret"} multi={field().type === "textarea"} placeholder={p.redacted?.includes(key()) ? "保存更改时请重新输入" : field().placeholder} /></If>
    </If>;
  }}</Each>;
}

/** Login drafts live with the page so leaving it cancels pending sessions. */
export function Login(p: PageProps) {
  const state = p.plugins, l = sourceLogin({ state, initialPlugin: p.route.id!, initialMethod: p.route.method, initialSource: state.value().sources.find(x => x.sourceId === p.route.source), onClose: p.back });
  const desc = l.descriptor;
  p.webUrl.set("");
  return <><Group title={desc()?.connection ? "参数" : "账户"}>
    <If when={!!desc()?.connection || l.activeMethod() === "password"}><PluginFields fields={l.fields()} values={l.values()}
      change={(key, value) => l.values.update(prev => ({ ...prev, [key]: value }))} /></If>
    <If when={l.activeMethod() === "web"}><Button title="打开登录网页" onPress={() => { p.webUrl.set(""); p.open("web", "网页登录", p.route.id); }} />
      <Text class="mx-4 text-xs text-muted-foreground">登录网页返回后，请手动粘贴登录 Cookie。</Text>
      <TextField title="登录完成后的 URL" value={p.webUrl()} change={p.webUrl.set} /></If>
    <If when={["cookie","web"].includes(l.activeMethod())}><TextField title="Cookie" value={l.cookie()} change={l.cookie.set} secret /></If>
    <If when={l.activeMethod() === "sms"}><TextField title="手机号" value={l.phone()} change={l.phone.set} /><Button title={l.cooldown() ? l.cooldown() + " 秒后重试" : "发送验证码"}
      disabled={!!l.cooldown() || state.busy()} onPress={() => void l.sendSms()} /><TextField title="验证码" value={l.code()} change={l.code.set} /></If>
    <If when={l.activeMethod() === "qrcode"}><SelectRow title="扫码方式" value={l.variant() || Object.keys(desc()?.auth?.qrcode?.variants ?? {})[0]}
      items={Object.entries(desc()?.auth?.qrcode?.variants ?? {}).map(([value,title]) => ({ value,title }))} choose={l.variant.set} />
      <If when={!!l.presentation().image}><Image class="size-48 self-center" src={String(l.presentation().image)} /></If>
      <Row title={l.qrStatus()} /><Button title="刷新二维码" onPress={() => void l.startQr()} /></If>
    <If when={!!desc()?.connection || l.activeMethod() !== "qrcode"}><Button title="验证并保存" disabled={state.busy()} onPress={() => { l.pageUrl.set(p.webUrl()); void l.submit(); }} /></If></Group>
    </>;
}

/** Web content occupies the pushed page; the final URL returns to the credential form. */
export function LoginBrowser(p: PageProps) {
  const auth = p.plugins.value().packages.find(pkg => pkg.id === p.route.id)?.auth?.web;
  const error = signal("");
  return <View class="flex-1"><WebView class="flex-1" src={auth?.url} userAgent={auth?.userAgent} incognito
    onNavigationStateChange={e => p.webUrl.set(e.url)} onError={e => error.set(e.message)} />
    <If when={!!error()}><Text class="text-destructive">{error()}</Text></If>
    <Button title="返回并填写 Cookie" onPress={p.back} /></View>;
}
