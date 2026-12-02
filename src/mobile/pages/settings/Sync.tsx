import { platform, signal, Text, View } from "nsh";
import { syncSettings } from "../../../state/syncSettings";
import { Button, ConfirmDialog, Group, Row, TextField, Tile } from "../../ui/kit";
import { exportBackup } from "./system";
import type { PageProps } from "./context";

/** Shows sync health and the two independent local backup tasks. */
export function Sync(p: PageProps) {
  const s = syncSettings(p), b = p.backup;
  const account = () => p.open("account", "同步账户");
  return <><Group title="跨设备同步" note={s.error() || s.value()?.error || s.notice()}>
    <Row first icon="sync" title={s.status().title} note="喜欢与歌单会在设备间自动合并。" />
    <Row title="最近同步" value={s.value()?.lastSynced ? new Date(s.value()!.lastSynced).toLocaleString() : "尚未同步"} />
    <Button title={s.connected() && s.gistId() ? "立即同步" : s.connected() ? "选择同步位置" : "连接 GitHub"} disabled={s.busy()}
      onPress={() => { if (s.connected() && s.gistId()) void s.syncNow(); else account(); }} /></Group>
    <Group title="账户"><Row first title="同步账户" note={s.value()?.username ? "GitHub · " + s.value()!.username : s.status().title} onPress={account} /></Group>
    <Group bare title="本机备份" note={b.error() || (b.result() ? ["备份已恢复，已保存恢复前的安全备份。", ...b.result()!.warnings, ...b.result()!.legacyPlugins.map(n => n + " 需安装新版插件")].join("\n") : "")}>
      <View class="flex-row gap-2.5"><Tile task icon="download" title="导出备份" value="保存设置、歌单、来源与插件" disabled={b.busy()}
        onPress={() => { b.includeToken.set(false); b.error.set(""); p.open("export", "导出备份"); }} />
      <Tile task icon="folder" title="导入备份" value="先查看内容，再决定是否恢复" disabled={b.busy()}
        onPress={() => void b.run(async () => { b.preview.set(null); await b.inspect(); if (b.preview()) p.open("preview", "备份预览"); })} /></View></Group></>;
}

/** Credential entry, binding and account removal operate on the live sync service. */
export function Account(p: PageProps) {
  const s = syncSettings(p), clear = signal(false);
  if (p.route.page === "bind") {
    async function bind(create: boolean) {
      if (create) await s.createGist(); else await s.bindGist();
      if (!s.error()) p.back();
    }
    return <Group title="绑定 Gist" note={s.error()}>
      <TextField title="Gist ID 或链接" value={s.gist()} change={s.gist.set} placeholder="https://gist.github.com/…" />
      <Button title="绑定 Gist" disabled={s.busy() || !s.gist().trim()} onPress={() => void bind(false)} />
      <Button title="创建私密 Gist" disabled={s.busy()} onPress={() => void bind(true)} /></Group>;
  }
  return <><Group title="账户与同步位置" note={s.error() || s.notice()}>
    <Row first title="GitHub 账户" value={s.value()?.username || (s.connected() ? "已连接" : "未连接")} />
    <Row title="当前 Gist" value={s.gistId() || "尚未绑定"} />
    <If when={s.connected()} else={<><TextField title="GitHub PAT（需要 gist 权限）" secret value={s.token()} change={s.token.set} />
      <If when={platform.os === "android"}><Text class="px-4 text-xs text-muted-foreground">令牌仅在本次运行有效，重新启动后需再次输入。</Text></If>
      <Button title="保存 PAT" disabled={s.busy() || !s.token().trim()} onPress={() => void s.saveToken()} /></>}>
      <Row title={s.gistId() ? "更换绑定的 Gist" : "绑定 Gist"} onPress={() => p.open("bind", "绑定 Gist")} /></If></Group>
    <If when={s.connected() || !!s.gistId()}><Group title="账户操作">
      <If when={s.connected()}><Row first title="清除 PAT" note="保留当前 Gist 绑定" disabled={s.busy()} onPress={() => clear.set(true)} /></If>
      <Row first={!s.connected()} title="断开同步" note="清除本机 PAT 和 Gist 绑定" disabled={s.busy()} onPress={() => s.confirming.set(true)} /></Group></If>
    <ConfirmDialog open={clear()} title="清除 PAT？" note="保留当前 Gist 绑定。" confirm="清除 PAT" busy={s.busy()} close={() => clear.set(false)}
      accept={async () => { await s.clearToken(); clear.set(false); if (!s.error()) p.back(); }} />
    <ConfirmDialog open={s.confirming()} title="断开同步？" note="清除本机 PAT 和 Gist 绑定，本地歌单与远端 Gist 均会保留。" confirm="断开同步"
      busy={s.busy()} close={() => s.confirming.set(false)} accept={async () => { await s.disconnect(); if (!s.error()) p.back(); }} /></>;
}

/** Exports the user-selected backup contents with the host share or save panel. */
export function Export(p: PageProps) {
  const b = p.backup, message = signal("");
  return <><Group title="导出内容" note="插件登录凭据会以明文写入备份。只把文件传给可信设备。">
    <Row first title="内容" value="设置、喜欢与歌单、来源与插件" />
    <Row title="包含 GitHub PAT" checked={b.includeToken()} toggle={b.includeToken.set} /></Group>
    <Group note={b.error() || message()}><Button title="导出备份" disabled={b.busy()} onPress={() => void b.run(async () => message.set(await exportBackup(p)))} /></Group></>;
}

/** Restore is available only after reading the chosen archive's manifest. */
export function Preview(p: PageProps) {
  const b = p.backup, confirm = signal(false), m = () => b.preview()?.meta;
  return <><If when={!!m()} else={<Text class="text-muted-foreground">请返回并重新选择备份文件。</Text>}>
    <Group title="备份文件"><Row first title="应用" value={[m()!.appName, m()!.appVersion, m()!.platform].join(" · ")} />
      <Row title="创建时间" value={m()!.createdAt} /><Row title="格式版本" value={String(m()!.schemaVersion)} />
      <Row title="GitHub PAT" value={m()!.includesToken ? "包含" : "未包含"} /></Group>
    <Group title="备份内容" note={b.preview()?.legacyPlugins.join("、")}><Row first title="资料库" value={b.contents("library") || "未包含"} />
      <Row title="应用数据" value={b.contents("app") || "未包含"} /></Group>
    <Group><Button title="恢复此备份…" variant="destructiveText" onPress={() => confirm.set(true)} /></Group></If>
    <ConfirmDialog open={confirm()} title="覆盖本机数据？" note={b.error() || "现有设置、歌单、来源与插件将被替换。恢复前会自动创建安全备份。"}
      confirm="确认覆盖" busy={b.busy()} close={() => confirm.set(false)} accept={() => void b.run(async () => { await b.restore(); confirm.set(false); p.back(); })} /></>;
}
