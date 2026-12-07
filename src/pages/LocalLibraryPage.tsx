import { cleanup, effect, resource, signal, Text, token, View } from "nsh";
import { CollectionsService, TrackList, type Core } from "haiku/native";
import { mirrorCore } from "../state/core";
import { Button } from "../ui/Button";
import { SearchField } from "../ui/SearchField";
import { SettingSelect } from "../ui/SettingsControls";
import { usePageRefresh } from "../shell/pageRefresh";
import { PlaylistEditor } from "./PlaylistEditor";
import { TrackEditor } from "./TrackEditor";

const sorts = [
  { value: "title", title: "标题" }, { value: "artist", title: "艺术家" }, { value: "album", title: "专辑" },
  { value: "track", title: "曲目号" }, { value: "duration", title: "时长" }, { value: "path", title: "路径" },
];

/**
 * 本地曲库页面：索引与查询句柄都在 Rust 里，列表虚拟化；页面刷新即重新扫描。
 * 行菜单的命令按本地曲目的能力接线：没有下载（文件已在本机），其余与歌单页一致。
 */
export function LocalLibraryPage(props: { core: Core; active: boolean; settings: () => void }) {
  const mirror = mirrorCore(props.core);
  const search = signal(""), sort = signal("title");
  const editing = signal<string[] | null>(null);
  const creating = signal<unknown[] | null>(null);
  const error = signal(""), scanning = signal(false);
  const query = () => ({ search: search(), sort: sort(), descending: false });

  let disposed = false;
  const source = resource(async () => {
    const handle = await props.core.library.query(query());
    if (disposed) { await props.core.library.releaseQuery(handle); return undefined; }
    return handle;
  });
  cleanup(() => { disposed = true; if (source()) void props.core.library.releaseQuery(source()!); });
  effect(() => {
    const handle = source(), value = query();
    if (handle) void props.core.library.setQuery(handle, value).catch((e) => error.set(String(e)));
  });

  usePageRefresh(() => props.active, {
    run: () => {
      scanning.set(true);
      void props.core.library.scan().catch((e) => error.set(String(e))).finally(() => scanning.set(false));
    },
    disabled: () => scanning() || mirror.library().scanning,
  });

  async function act(action: () => unknown) {
    error.set("");
    try { await action(); } catch (e) { error.set(String(e)); }
  }
  async function tracks(ids: string[]) {
    return source() ? await CollectionsService.selectedTracks(source()!, ids) as any[] : [];
  }
  async function command(name: string, ids: string[]) {
    await act(async () => {
      if (name === "play") { await props.core.library.playSource(source()!, ids[0]); return; }
      if (name === "edit") { editing.set(ids); return; }
      if (name === "scrape") { await props.core.scrape.start(ids, {}); return; }
      if (name === "reveal") { for (const id of ids) await props.core.library.reveal(id); return; }
      if (name === "new-playlist") { creating.set(await tracks(ids)); return; }
      const list = await tracks(ids);
      if (name === "append") await props.core.player.append(list);
      if (name === "next") for (const track of [...list].reverse()) await props.core.player.playNext(track);
    });
  }

  const player = () => mirror.player();
  return <View testID="page-local" class="flex-1 min-h-0"
    style={{ display: props.active ? "flex" : "none", flexDirection: "column" }}>
    <View class="flex-col gap-3 pl-(--content-inset-left) pr-(--content-inset-right) pb-3">
      <View class="flex-row items-center gap-2">
        <Text role="header" class="flex-1 text-xl font-semibold text-foreground">本地曲库</Text>
        <Text class="text-xs text-muted-foreground">{`${mirror.library().report.count} 首`}</Text>
      </View>
      <View class="flex-row items-end gap-2">
        <View class="flex-1">
          <SearchField label="搜索本地曲库" value={search()} placeholder="标题、艺术家或专辑"
            onChange={(value) => search.set(value)} />
        </View>
        <SettingSelect label="排序" value={sort()} items={sorts} onChange={(value) => sort.set(value)} />
      </View>
      <If when={!!error()}><Text class="text-sm text-destructive">{error()}</Text></If>
    </View>
    <If when={!!source() && mirror.library().report.count > 0} else={
      <View class="flex-1 items-center justify-center gap-3">
        <Text class="text-lg font-semibold text-foreground">还没有本地歌曲</Text>
        <Text class="text-sm text-muted-foreground">在设置 → 本地曲库添加音乐文件夹。</Text>
        <Button label="打开设置…" onPress={props.settings} />
      </View>}>
      <TrackList class="flex-1 min-h-0" source={source()!} active={props.active && !editing() && !creating()}
        bottomInset={token("dock-scroll-clearance")}
        currentId={player()?.current ? JSON.stringify([(player().current as any).source, "track", player().current!.id]) : null}
        onPlay={(event) => void act(() => props.core.library.playSource(event.source, event.id))}
        onAction={(event) => void command(event.command, event.ids)} />
    </If>
    <If when={!!editing()}><TrackEditor core={props.core} ids={editing()!} onClose={() => editing.set(null)} /></If>
    <If when={!!creating()}><PlaylistEditor core={props.core} tracks={creating()!} onClose={() => creating.set(null)} /></If>
  </View>;
}
