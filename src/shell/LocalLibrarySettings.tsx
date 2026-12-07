import { cleanup, Image, resource, signal, Text, token, View } from "nsh";
import { TrackList, type Core } from "haiku/native";
import { mirrorCore } from "../state/core";
import { localLibrary } from "../state/localLibrary";
import { TrackEditor } from "../pages/TrackEditor";
import { Button } from "../ui/Button";
import { Field } from "../ui/LibraryControls";
import { SettingCardBlock, SettingSection, SettingSelect } from "../ui/SettingsControls";

const sorts = [
  { value: "title", title: "标题" }, { value: "artist", title: "艺术家" }, { value: "album", title: "专辑" },
  { value: "track", title: "曲目号" }, { value: "duration", title: "时长" }, { value: "path", title: "路径" },
];

/** 艺术家字段在 SDK 曲目里既可能是字符串也可能是实体，统一取名字。 */
const artistNames = (track: any) => (track?.artists ?? []).map((a: any) => (typeof a === "string" ? a : a.name)).join("、");

/** 规范化后的根目录带 Windows 的 `\\?\` 前缀（网络盘还会变成 UNC），展示时还原成用户看得懂的路径。 */
const displayRoot = (root: string) => root.replace(/^\\\\\?\\UNC\\/i, "\\\\").replace(/^\\\\\?\\/, "");

/**
 * 本地曲库：管理扫描根目录、触发扫描并浏览扫到的曲目。
 * 列表由 Rust 的查询句柄驱动（虚拟化），选中曲目时读出它的有效元数据与封面。
 */
export function LocalLibrarySettings(props: { core: Core }) {
  const library = localLibrary(props.core);
  const player = mirrorCore(props.core).player;
  const query = signal({ search: "", sort: "title", descending: false });
  const selectedId = signal<string | null>(null);
  const editing = signal<string[] | null>(null);
  // 句柄只建一次；之后的搜索与排序原地改查询，列表保留选择与滚动位置。
  let retained: number | undefined;
  const handle = resource(() => query(), async (next) => {
    if (retained === undefined) { retained = await props.core.library.query(next); return retained; }
    await props.core.library.setQuery(retained, next);
    return retained;
  });
  cleanup(() => { if (retained !== undefined) void props.core.library.releaseQuery(retained); });

  const snapshot = () => library.snapshot();
  // 读一次 snapshot：编辑或扫描改写索引后，卡片随 revision 重新取有效元数据。
  const selected = () => { library.snapshot(); return selectedId() ? props.core.library.track(selectedId()!) as any : null; };
  // 本地封面是磁盘路径，宿主不为任意路径授权图片；由 Rust 缩放后内联成 data URL 才画得出来。
  const cover = resource(() => [selectedId(), library.snapshot().revision] as const, async ([id]) => (id ? await props.core.library.coverDataUrl(id, 256) : null));
  const rows = () => Math.min(Math.max(snapshot().report.count, 1), 10);
  /** 从选中曲目开始播放当前筛选结果；设置是模态表面，列表的双击与回车在这里不触发。 */
  const play = () => {
    const id = selectedId();
    if (!id || handle() === undefined) return;
    void props.core.library.playSource(handle()!, id).catch(err => library.error.set(String(err)));
  };

  return <View testID="local-library-settings" class="flex-col gap-5">
    <SettingSection title="音乐文件夹" description="文件夹会被递归扫描。封面依次取文件内嵌、同名图片、目录里的 cover / folder / front 等图片。">
      <SettingCardBlock>
        <View class="flex-row items-center justify-between gap-2">
          <Text class="text-xs text-muted-foreground">
            {library.roots().length ? `已添加 ${library.roots().length} 个文件夹` : "还没有添加文件夹"}
          </Text>
          <View class="flex-row gap-2">
            <Button label="添加文件夹…" size="sm" disabled={library.busy()} onPress={() => void library.addFolders()} />
            <Button label="重新扫描" size="sm" disabled={library.busy() || !library.roots().length}
              onPress={() => void library.rescan()} />
            <If when={snapshot().scanning}>
              <Button label="取消扫描" size="sm" onPress={() => library.cancel()} />
            </If>
          </View>
        </View>
        <Each of={library.roots()} key={root => root}>{root =>
          <View class="flex-row items-center justify-between gap-2">
            <Text class="min-w-0 flex-1 text-foreground" style={{ numberOfLines: 1, fontSize: token("control-text-size") }}>
              {displayRoot(root())}
            </Text>
            <Button label="移除" size="sm" variant="destructive" disabled={library.busy()}
              accessibilityLabel={`移除 ${displayRoot(root())}`} onPress={() => void library.removeRoot(root())} />
          </View>}
        </Each>
      </SettingCardBlock>
    </SettingSection>

    <SettingSection title="扫描结果">
      <SettingCardBlock>
        <Text class="text-foreground" style={{ fontSize: token("control-text-size") }}>
          {`共 ${snapshot().report.count} 首歌曲 · 跳过 ${snapshot().report.skipped} 项`}
        </Text>
        <If when={snapshot().scanning}>
          <Text class="text-xs text-muted-foreground">
            {`正在扫描 ${snapshot().progress.scanned} / ${snapshot().progress.total} · ${snapshot().progress.current}`}
          </Text>
        </If>
        <Each of={snapshot().report.errors.slice(0, 3)} key={message => message}>{message =>
          <Text class="text-xs text-destructive" style={{ numberOfLines: 1 }}>{message()}</Text>}
        </Each>
        <If when={snapshot().report.errors.length > 3}>
          <Text class="text-xs text-muted-foreground">{ `另有 ${snapshot().report.errors.length - 3} 个文件无法读取` }</Text>
        </If>
      </SettingCardBlock>
    </SettingSection>

    <SettingSection title="标签修复" description="把按 Latin-1 读入的乱码标签还原成真实编码，保存为应用内覆盖；可在曲目编辑里「重置」撤销。">
      <SettingCardBlock>
        <View class="flex-row items-center justify-between gap-2">
          <Text class="text-xs text-muted-foreground">
            {library.repaired() ? `已检查 ${library.repaired()!.checked} 首，修复 ${library.repaired()!.repaired} 首` : "尚未修复"}
          </Text>
          <Button label="修复标签编码" size="sm" loading={library.repairing()}
            disabled={library.busy() || !snapshot().report.count} onPress={() => void library.repairAll()} />
        </View>
      </SettingCardBlock>
    </SettingSection>

    <SettingSection title="曲目" description="选中曲目查看它的封面与文件路径，可播放或编辑元数据。">
      <SettingCardBlock>
        <View class="flex-row items-end gap-2">
          <View class="flex-1">
            <Field label="搜索" value={query().search} placeholder="标题、艺术家或专辑"
              onChange={search => query.set({ ...query(), search })} />
          </View>
          <SettingSelect label="排序" value={query().sort} items={sorts}
            onChange={sort => query.set({ ...query(), sort })} />
        </View>
      </SettingCardBlock>
      {/* 选中卡片放在列表上方：列表自己滚动，卡片不必跟着滚出视野。 */}
      <If when={!!selected()}>
        <SettingCardBlock divider>
          <View class="flex-row items-center gap-3">
            <View class="size-16 shrink-0 items-center justify-center overflow-hidden rounded-(--radius-panel) bg-muted">
              <If when={!!cover()}><Image src={cover()!} class="size-16" /></If>
              <If when={!cover()}><Text class="text-muted-foreground">♪</Text></If>
            </View>
            <View class="min-w-0 flex-1 flex-col gap-0.5">
              <Text class="text-foreground" style={{ numberOfLines: 1, fontSize: token("control-text-size") }}>{selected().title}</Text>
              <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                {[artistNames(selected()), selected().album?.title].filter(Boolean).join(" · ") || "未知艺术家"}
              </Text>
              <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>{displayRoot(selected().id)}</Text>
            </View>
            <View class="flex-col gap-2">
              <Button label="播放" size="sm" variant="primary" onPress={play} />
              <Button label="编辑…" size="sm" onPress={() => editing.set([selectedId()!])} />
            </View>
          </View>
        </SettingCardBlock>
      </If>
      <If when={!!handle.error()}>
        <Text class="text-sm text-destructive">{String(handle.error())}</Text>
      </If>
      <If when={!!handle() && snapshot().report.count > 0}>
        <View class="shrink-0 min-h-0"
          style={{ height: rows() * token("track-row-height") + token("compact-control-height") + 8 }}>
          <TrackList class="flex-1 min-h-0" source={handle()!} active
            currentId={player()?.current ? JSON.stringify([(player().current as any).source, "track", player().current!.id]) : null}
            onSelectionChange={e => selectedId.set(e.ids[0] ?? null)}
            onPlay={e => { void props.core.library.playSource(e.source, e.id).catch(err => library.error.set(String(err))); }} />
        </View>
      </If>
    </SettingSection>

    <If when={!!editing()}><TrackEditor core={props.core} ids={editing()!} onClose={() => editing.set(null)} /></If>

    <If when={!!library.error()}><Text class="text-sm text-destructive">{library.error()}</Text></If>
  </View>;
}
