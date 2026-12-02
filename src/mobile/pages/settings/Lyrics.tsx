import { computed, signal, Text, View, type AnimatedValue } from "nsh";
import { lyricsSettings } from "../../../state/lyricsSettings";
import { Button, ConfirmDialog, Group, OrderButtons, Row, SelectRow, SettingsList, TextField } from "../../ui/kit";
import type { PageProps } from "./context";

/** Only enabled providers participate in lookup order. */
export function Lyrics(p: PageProps & { scroll: AnimatedValue }) {
  const l = lyricsSettings(p), sorting = signal(false);
  const groups = computed(() => {
    const disabled = new Set(l.settings().lyricsProvidersDisabled), providers = l.providers();
    return [
      { title: "已启用 · 按查找顺序", items: providers.filter(x => !disabled.has(x.id)), empty: "暂无来源" },
      { title: "已停用", items: providers.filter(x => disabled.has(x.id)), empty: "暂无来源" },
    ];
  });
  const orderAction = () => <Button title={sorting() ? "完成" : "调整顺序"} onPress={() => sorting.set(!sorting())} />;
  return <SettingsList scroll={p.scroll} bottom={p.bottom} id={x => x.id}
    groups={[{ ...groups()[0], action: orderAction }, groups()[1]]}
    header={<Group><Row first title="自动查找远端歌词" note="优先使用本地文件和音乐来源的歌词。" checked={l.settings().lyricsAutoSearch}
      toggle={lyricsAutoSearch => void p.settings.update({ lyricsAutoSearch })} /></Group>}
    footer={<View class="mt-2 gap-2"><Group><Button title="＋ 添加 HTTP 来源" onPress={() => p.open("provider", "添加 HTTP 来源")} /></Group>
      <Text class="mx-2 text-xs text-muted-foreground">按启用列表依次查找，优先采用逐字歌词。</Text>
      <If when={!!p.settings.error()}><Text class="text-destructive">{p.settings.error()}</Text></If></View>}>
    {(provider, index, count) => {
      const enabled = () => !l.settings().lyricsProvidersDisabled.includes(provider().id);
      const editingOrder = () => enabled() && sorting();
      return <Row first={!index()} ordinal={enabled() ? String(index() + 1).padStart(2, "0") : "—"} title={provider().name}
        note={l.custom(provider().id) ? "自定义 HTTP · 编辑" : undefined} checked={enabled()}
        onPress={l.custom(provider().id) ? () => p.open("provider", "编辑 HTTP 来源", provider().id) : undefined}
        toggle={editingOrder() ? undefined : on => void l.enable(provider().id, on)}>
        <If when={editingOrder()}><OrderButtons title={provider().name} index={index()} count={count()} move={by => l.moveEnabled(provider().id, by)} /></If>
      </Row>;
    }}</SettingsList>;
}

/** Stores a validated HTTP provider before returning to the ordered list. */
export function Provider(p: PageProps) {
  const l = lyricsSettings(p);
  const removing = signal(false);
  l.edit(p.route.id ? l.custom(p.route.id) : undefined);
  return <><Group title="HTTP 来源" note={l.error()}>
    <TextField title="名称" value={l.name()} change={l.name.set} /><TextField title="URL 模板" value={l.url()} change={l.url.set} placeholder="https://…" />
    <SelectRow title="响应类型" items={[{ value: "text", title: "文本 / LRC" }, { value: "json", title: "JSON" }]} value={l.response()} choose={l.response.set} />
    <If when={l.response() === "json"}><TextField title="JSON 路径" value={l.path()} change={l.path.set} placeholder="data.lyrics.0" /></If>
    <TextField title="Headers（JSON）" multi value={l.headers()} change={l.headers.set} />
    </Group><Button variant="primary" title="保存来源" onPress={async () => { await l.save(); if (!l.editing()) p.back(); }} />
    <If when={!!p.route.id}><Button title="删除来源" variant="destructiveText" onPress={() => removing.set(true)} /></If>
    <ConfirmDialog open={removing()} title="删除歌词来源？" note={l.name()} confirm="删除来源" close={() => removing.set(false)}
      accept={async () => { await l.remove(p.route.id!); if (!p.settings.error()) p.back(); else removing.set(false); }} /></>;
}
