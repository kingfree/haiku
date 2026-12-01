import { platform, signal, Text } from "nsh";
import { syncSettings } from "../../../state/syncSettings";
import { Button, ConfirmSheet, Group, Row, Sheet, TextField } from "../../ui/kit";
import { exportBackup } from "./system";
import type { PageProps } from "./context";

/** Keeps account credentials out of routes and retains only the inspected backup for restore. */
export function Sync(p: PageProps) {
  const s = syncSettings(p), b = p.backup, clear = signal(false), message = signal("");
  return <><Group title="GitHub 同步" note={s.error() || s.value()?.error || s.notice()}>
    <If when={!s.connected()}><Row first title="连接后，喜欢与歌单会在你的设备间自动合并。" /><TextField title="GitHub PAT（需要 gist 权限）" secret value={s.token()} change={s.token.set} />
      <If when={platform.os === "android"}><Text class="px-4 text-xs text-muted-foreground">令牌仅在本次运行有效，重新启动后需再次输入。</Text></If>
      <Button title="保存 PAT" disabled={s.busy() || !s.token().trim()} onPress={() => void s.saveToken()} /></If>
    <If when={s.connected()}><Row first title={s.value()?.username || "GitHub 账户"} note={s.status().title}
      logo={s.value()?.username ? `https://github.com/${encodeURIComponent(s.value()!.username)}.png?size=80` : undefined} fallbackIcon="user" />
      <If when={!!s.gistId()}><Row title="当前 Gist" value={s.gistId()} onPress={() => s.rebinding.set(!s.rebinding())} />
        <Row title="最近同步" value={s.value()?.lastSynced ? new Date(s.value()!.lastSynced).toLocaleString() : "尚未同步"} />
        <Button title="立即同步" disabled={s.busy()} onPress={() => void s.syncNow()} /></If>
      <If when={!s.gistId()}><Button title="创建私密 Gist" disabled={s.busy()} onPress={() => void s.createGist()} /></If>
      <If when={!s.gistId() || s.rebinding()}><TextField title="绑定 Gist" value={s.gist()} change={s.gist.set} placeholder="Gist ID 或 https://gist.github.com/…" />
        <Button title="绑定 Gist" disabled={s.busy() || !s.gist().trim()} onPress={() => void s.bindGist()} /></If>
      <Button title="清除 PAT" variant="destructiveText" disabled={s.busy()} onPress={() => clear.set(true)} /></If>
    <If when={s.connected() || !!s.gistId()}><Button title="断开同步…" variant="destructiveText" disabled={s.busy()} onPress={() => s.confirming.set(true)} /></If></Group>
    <Group title="备份与恢复" note={b.error() || message() || (b.result() ? ["备份已恢复，已保存恢复前的安全备份。", ...b.result()!.warnings, ...b.result()!.legacyPlugins.map(n => n + " 需安装新版插件")].join("\n") : "")}>
      <Row first title="导出备份" disabled={b.busy()} onPress={() => { b.includeToken.set(false); b.error.set(""); b.exporting.set(true); }} />
      <Row title="导入备份" disabled={b.busy()} onPress={() => void b.run(async () => { b.preview.set(null); message.set(""); await b.inspect(); if (b.preview()) p.open("preview", "备份预览"); })} /></Group>
    <Sheet open={b.exporting()} title="导出 Haiku 备份" note="插件登录凭据会以明文保存。勾选后，GitHub PAT 也会写入文件，请仅向可信设备传输。"
      close={() => { if (!b.busy()) b.exporting.set(false); }}><Row first title="包含 GitHub PAT" checked={b.includeToken()} toggle={b.includeToken.set} />
      <Button variant="primary" title="导出…" disabled={b.busy()} onPress={() => void b.run(async () => message.set(await exportBackup(p)))} />
      <Text class="text-destructive">{b.error()}</Text></Sheet>
    <ConfirmSheet open={clear()} title="清除 PAT？" note="保留当前 Gist 绑定。" confirm="清除 PAT" busy={s.busy()} close={() => clear.set(false)}
      accept={async () => { await s.clearToken(); if (!s.error()) clear.set(false); }} />
    <ConfirmSheet open={s.confirming()} title="断开同步？" note="清除本机 PAT 和 Gist 绑定，本地歌单与远端 Gist 均会保留。" confirm="断开同步"
      busy={s.busy()} close={() => s.confirming.set(false)} accept={() => void s.disconnect()} /></>;
}

/** Import consumes the snapshot the user previewed. */
export function Preview(p: PageProps) {
  const b = p.backup, confirm = signal(false), m = () => b.preview()?.meta;
  return <><If when={!!m()}><Group title="备份内容" note={b.preview()?.legacyPlugins.join("、")}>
    <Row first title={m()!.appName + " " + m()!.appVersion} value={m()!.platform} /><Row title="创建时间" value={m()!.createdAt} />
    <Row title="格式版本" value={String(m()!.schemaVersion)} /><Row title="内容" note={b.contents()} />
    <Row title="GitHub PAT" value={m()!.includesToken ? "包含" : "未包含"} /><Button title="恢复此备份…" variant="destructiveText" onPress={() => confirm.set(true)} /></Group></If>
    <If when={!m()}><Text class="text-muted-foreground">请返回并重新选择备份文件。</Text></If>
    <ConfirmSheet open={confirm()} title="覆盖本机数据？" note={b.error() || "现有设置、歌单、来源与插件将被替换。恢复前会自动创建安全备份。"}
      confirm="确认覆盖" busy={b.busy()} close={() => confirm.set(false)} accept={() => void b.run(async () => { await b.restore(); confirm.set(false); p.back(); })} /></>;
}
