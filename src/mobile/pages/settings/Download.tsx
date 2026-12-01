import { platform, signal, type InputRef } from "nsh";
import { downloadSettings } from "../../../state/downloadSettings";
import { Button, Group, Row, Sheet, TextField, SelectRow } from "../../ui/kit";
import type { PageProps } from "./context";

const options = (pairs: string[][]) => pairs.map(([value, title]) => ({ value, title }));

/** Directory migration and new-job defaults share the download service. */
export function Download(p: PageProps) {
  const d = downloadSettings(p), s = d.value, folder = signal(""), choosing = signal(false);
  const mobile = platform.os === "ios" || platform.os === "android";
  const root = p.core.dataDir() + "/Downloads";
  const progress = () => d.progress();
  return <><Group title="下载位置" note={d.error() || progress().errors.join("、") || (progress().running || d.reported() ? `已处理 ${progress().completed}/${progress().total}，已移动 ${progress().moved} 个文件` : "")}>
    <Row first title="下载目录" note={s().downloadDir || (mobile ? root : "~/Music/Haiku")} disabled={d.busy()}
      onPress={() => { if (mobile) { folder.set(""); choosing.set(true); } else void d.pickDirectory(); }} /></Group>
    <Group title="下载策略"><SelectRow first title="下载音质" value={s().downloadQuality} items={options([["standard","标准"],["high","高品质"],["lossless","无损"],["hires","高解析"]])}
      choose={downloadQuality => void p.settings.update({ downloadQuality })} /><SelectRow title="同时下载" value={String(s().downloadConcurrency)}
      items={[1,2,3,4,5].map(n => ({ value: String(n), title: `${n} 个任务` }))} choose={v => void p.settings.update({ downloadConcurrency: Number(v) })} />
      <Row title="复用同音质缓存" checked={s().downloadReuseMediaCache} toggle={downloadReuseMediaCache => void p.settings.update({ downloadReuseMediaCache })} /></Group>
    <Group title="封面与歌词"><SelectRow first title="封面保存" value={s().downloadCoverMode} items={d.modes} choose={downloadCoverMode => void p.settings.update({ downloadCoverMode })} />
      <Row title="优先高清封面" checked={s().downloadCoverHd} toggle={downloadCoverHd => void p.settings.update({ downloadCoverHd })} />
      <SelectRow title="歌词保存" value={s().downloadLyricsMode} items={d.modes} choose={downloadLyricsMode => void p.settings.update({ downloadLyricsMode })} />
      <Row title="歌词包含译文" checked={s().downloadLyricsTranslation} toggle={downloadLyricsTranslation => void p.settings.update({ downloadLyricsTranslation })} /></Group>
    <Group title="命名"><SelectRow first title="目录布局" value={s().downloadLayout} items={options([["flat","平铺"],["artist","艺术家"],["artist-album","艺术家 / 专辑"],["playlist","歌单"],["provider","来源"]])}
      choose={downloadLayout => void p.settings.update({ downloadLayout })} /><Row title="文件名模板" value={s().downloadNaming} onPress={() => p.open("template", "文件名模板")} /></Group>
    <Sheet open={choosing()} title="选择下载目录" note="文件保存在 Haiku 的 Downloads 内。留空使用默认目录，或输入子目录名。" close={() => choosing.set(false)}>
      <TextField inset={false} title="子目录" value={folder()} change={folder.set} /><Button variant="primary" title="使用此目录" disabled={/[\/\\\x00-\x1f]/.test(folder()) || [".",".."].includes(folder().trim())}
        onPress={() => { d.directory.set(folder().trim() ? root + "/" + folder().trim() : root); choosing.set(false); d.confirming.set(true); }} /></Sheet>
    <Sheet open={d.confirming()} title="更换下载目录" note={d.error() || d.directory()} close={() => { if (!d.busy()) d.confirming.set(false); }}>
      <Button title="移动已有文件" disabled={d.busy()} onPress={() => void d.changeDirectory("move")} /><Button title="保留原位置" disabled={d.busy()} onPress={() => void d.changeDirectory("keep")} /></Sheet></>;
}

/** Insert the selected variable at the caret, replacing selected text. */
export function Template(p: PageProps) {
  const draft = signal(p.settings.value()!.downloadNaming);
  let start = draft().length, end = start, input: InputRef;
  function insert(variable: string) {
    draft.set(draft().slice(0, start) + variable + draft().slice(end));
    start += variable.length;
    end = start;
    input.setSelection(start, end);
  }
  return <><Group><TextField title="文件名模板" value={draft()} change={draft.set}
    inputRef={node => { input = node; }} select={(a, b) => { start = a; end = b; }} /></Group><Group title="可用变量">
    <Each of={["{artist}","{title}","{album}","{index}"]}>{v => <Button title={v()} onPress={() => insert(v())} />}</Each></Group>
    <Button variant="primary" title="保存模板" onPress={async () => { await p.settings.update({ downloadNaming: draft() }); if (!p.settings.error()) p.back(); }} /></>;
}
