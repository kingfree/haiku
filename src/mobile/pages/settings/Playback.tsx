import { Scroll, signal, Text, View } from "nsh";
import { audioSettings, bands, EQ_RANGE, signed } from "../../../state/audioSettings";
import { Button, ConfirmSheet, Group, Row, Sheet, Slider, SliderRow, TextField, SelectRow } from "../../ui/kit";
import type { PageProps } from "./context";

/** Sound settings and ten frequency bands write to the live audio graph. */
export function Playback(p: PageProps) {
  const a = audioSettings(p), e = a.e, reset = signal(false);
  return <><Group title="播放"><Row first title="播放时保持屏幕常亮" checked={p.settings.value()!.preventScreenSleepOnPlayer}
    toggle={preventScreenSleepOnPlayer => void p.settings.update({ preventScreenSleepOnPlayer })} /></Group>
    <Group title="声音"><Row first title="响度均衡" note="让不同歌曲的音量保持一致（EBU R128，−18 LUFS）" checked={p.settings.value()!.volumeNormalization}
      toggle={volumeNormalization => void p.settings.update({ volumeNormalization })} /><Row title="单声道" checked={e().mono} toggle={mono => a.update({ mono })} />
      <SliderRow title="左右平衡" value={e().balance} display={signed(e().balance)} min={-1} max={1} step={0.1} change={balance => a.update({ balance })} />
      <SliderRow title="声场宽度" value={e().stereoWidth} display={`${Math.round(e().stereoWidth * 100)}%`} min={0} max={2} step={0.1} disabled={e().mono} change={stereoWidth => a.update({ stereoWidth })} /></Group>
    <Group title="均衡器"><Row first title="启用均衡器" checked={e().enabled} toggle={enabled => a.update({ enabled })} />
      <SelectRow title="预设" value={e().presetId || "已调整"} items={[...a.allPresets().map(x => ({ value: x.id, title: x.name })), { value: "new", title: "新建预设…" },
        ...(a.currentPreset() ? [{ value: "save", title: "覆盖当前预设" }, { value: "delete", title: "删除当前预设" }] : [])]}
        choose={id => { if (id === "new") { a.name.set(""); a.saving.set(true); } else if (id === "delete") a.deleting.set(e().presetId); else if (id === "save") a.overwrite(); else a.select(id); }} />
      <SliderRow title="前级增益" value={e().preampDb} display={`${signed(e().preampDb)} dB`} min={-12} max={12} step={0.5} disabled={e().autoPreamp} change={preampDb => a.update({ preampDb })} />
      <Row title="自动前级增益" checked={e().autoPreamp} toggle={autoPreamp => a.update({ autoPreamp })} />
      <Scroll horizontal scrollbar={false} contentClass="grow flex-row px-2 py-2"><Each of={bands}>{(label, i) => <View class="grow min-w-11 items-center gap-1">
        <Text class="text-muted-foreground" style={{ fontSize: 10, fontVariant: ["tabular-nums"] }}>{signed(e().bandGainsDb[i()], 0)}</Text>
        <Slider vertical title={`${label()} Hz`} min={-EQ_RANGE} max={EQ_RANGE} step={0.5} value={e().bandGainsDb[i()]} change={v => a.setBand(i(), v)} />
        <Text class="text-muted-foreground" style={{ fontSize: 10 }}>{label()}</Text></View>}</Each></Scroll></Group>
    <Button title="恢复默认音效" variant="destructiveText" onPress={() => reset.set(true)} />
    <Sheet open={a.saving()} title="新建预设" close={() => a.saving.set(false)}><TextField inset={false} title="名称" value={a.name()} change={a.name.set} />
      <Button variant="primary" title="存储" disabled={!a.name().trim()} onPress={a.savePreset} /></Sheet>
    <ConfirmSheet open={!!a.deleting()} title="删除当前预设？" note={a.currentPreset()?.name ?? ""} confirm="删除预设" close={() => a.deleting.set(null)} accept={() => void a.remove()} />
    <ConfirmSheet open={reset()} title="恢复默认音效？" note="自定义预设会保留。" confirm="恢复默认音效" close={() => reset.set(false)} accept={() => { a.reset(); reset.set(false); }} /></>;
}
