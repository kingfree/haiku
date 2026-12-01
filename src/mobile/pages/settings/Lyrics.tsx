import { createAnimatedValue, signal, View } from "nsh";
import { lyricsSettings } from "../../../state/lyricsSettings";
import { Button, ConfirmSheet, OrderHandle, Group, Row, TextField, SelectRow } from "../../ui/kit";
import type { PageProps } from "./context";

/** Only user-defined providers can be edited or removed. */
export function Lyrics(p: PageProps) {
  const l = lyricsSettings(p), revealed = signal(""), removing = signal("");
  return <><Group title="歌词来源" note="本地文件与音乐来源优先；远端按以下顺序查找，逐字歌词优先。">
    <Row first title="自动查找远端歌词" checked={l.settings().lyricsAutoSearch} toggle={lyricsAutoSearch => void p.settings.update({ lyricsAutoSearch })} />
    <Each of={l.providers()} key={x => x.id}>{x => {
      const drag = createAnimatedValue(0);
      return <View pan={l.custom(x().id) ? { x: drag } : undefined} panActivation={{ activeOffsetX: 12, failOffsetY: 8 }}
        onPanEnd={e => { if (!e.cancelled && Math.abs(e.translation.x) >= 32) revealed.set(e.translation.x < 0 ? x().id : ""); drag.set(0); }}>
        <Row title={x().name} note={l.custom(x().id) ? "自定义 HTTP" : "内置提供方"} checked={!l.settings().lyricsProvidersDisabled.includes(x().id)}
          toggle={v => void l.enable(x().id, v)} onPress={l.custom(x().id) ? () => p.open("provider", "编辑 HTTP 来源", x().id) : undefined}>
          <OrderHandle title={x().name} move={offset => l.move(x().id, offset)} /></Row>
        <If when={revealed() === x().id}><Button title="删除来源" variant="destructiveText" onPress={() => removing.set(x().id)} /></If></View>;
    }}</Each><Button title="添加 HTTP 来源" onPress={() => p.open("provider", "添加 HTTP 来源")} /></Group>
    <ConfirmSheet open={!!removing()} title="删除歌词来源？" note={l.custom(removing())?.name ?? ""} confirm="删除来源" close={() => removing.set("")}
      accept={async () => { await l.remove(removing()); if (!p.settings.error()) removing.set(""); }} /></>;
}

/** Stores a validated HTTP provider before returning to the ordered list. */
export function Provider(p: PageProps) {
  const l = lyricsSettings(p);
  l.edit(p.route.id ? l.custom(p.route.id) : undefined);
  return <Group title="HTTP 来源" note={l.error()}>
    <TextField title="名称" value={l.name()} change={l.name.set} /><TextField title="URL 模板" value={l.url()} change={l.url.set} placeholder="https://…" />
    <SelectRow title="响应类型" items={[{ value: "text", title: "文本 / LRC" }, { value: "json", title: "JSON" }]} value={l.response()} choose={l.response.set} />
    <If when={l.response() === "json"}><TextField title="JSON 路径" value={l.path()} change={l.path.set} placeholder="data.lyrics.0" /></If>
    <TextField title="Headers（JSON）" multi value={l.headers()} change={l.headers.set} />
    <Button title="保存来源" onPress={async () => { await l.save(); if (!l.editing()) p.back(); }} /></Group>;
}
