import { computed, List, signal, Text, token, View } from "nsh";
import { Button as Pressable } from "nsh/base";
import type { Core } from "haiku/native";
import { artistCredit, type HomeTrack } from "../../state/home";
import { likedTracks, mirrorCollections } from "../../state/collections";
import { trackKey } from "../../state/playback";
import { errorMessage, toast } from "../../state/toasts";
import { focus } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { Button, Sheet, TextField } from "./kit";
import type { PlaylistDetailPalette } from "./detailPalette";
import { ShelfCover } from "./ShelfCover";

/** Detail pages own a single menu and destination picker outside their recycled song rows. */
export function trackActions(core: Core) {
  const track = signal<HomeTrack>(), saving = signal<HomeTrack[]>([]), liked = likedTracks(core);
  async function run(work: () => unknown, title: string) {
    try { await work(); toast.show({ title, tone: "success" }); }
    catch (e) { toast.show({ title: "操作失败", description: errorMessage(e), tone: "error" }); }
  }
  return { core, track, saving, liked, run,
    append: (t: HomeTrack) => run(() => core.player.append([t]), "已加入队列"),
    toggle: (t: HomeTrack) => core.collections.setLiked(t),
  };
}
type Actions = ReturnType<typeof trackActions>;
/** A separate touch target prevents row playback when acting on a song. */
export function IconAction(p: { title: string; icon: IconName; selected?: boolean; tint?: string; press: () => void }) {
  return <Pressable accessibilityLabel={p.title} selected={p.selected} onPress={p.press} class="size-(--mobile-touch-target) items-center justify-center active:opacity-60">
    <Icon name={p.icon} small tint={p.tint} color={p.selected ? "primary" : "muted-foreground"} /></Pressable>;
}

/** Playlist rows reserve the trailing touch target for the song menu. */
export function DetailSong(p: { track: HomeTrack; sourceName?: string; palette?: PlaylistDetailPalette; index: number; playing: boolean; actions: Actions; play: () => void }) {
  const liked = () => p.actions.liked().has(trackKey(p.track));
  const line = { numberOfLines: 1, textOverflow: "ellipsis" } as const;
  return <View class={`ml-(--mobile-page-inset) flex-row items-center ${p.palette
    ? "min-h-(--mobile-playlist-track-height) mr-3"
    : "h-(--mobile-track-height) mr-(--mobile-page-inset)"}`}>
    <Pressable accessibilityLabel={"播放" + p.track.title} onPress={p.play}
      class={`flex-1 self-stretch min-w-0 flex-row items-center active:opacity-60 ${p.palette ? "py-2.5" : ""}`}>
      <Text class={`shrink-0 text-muted-foreground ${p.palette ? "w-7 text-sm tabular-nums" : "w-6 text-xs font-mono"}`}
        style={{ color: p.palette?.muted }}>{p.palette ? String(p.index + 1) : String(p.index + 1).padStart(2, "0")}</Text>
      <If when={!!p.palette}><ShelfCover src={p.track.cover} class="size-(--mobile-playlist-track-cover) rounded-(--mobile-playlist-track-radius)" /></If>
      <View class={`flex-1 min-w-0 ${p.palette ? "ml-3 mr-1.5 gap-0.5" : "ml-2 gap-0.5"}`}>
        <Text class={`${p.playing ? "font-semibold text-primary" : "font-medium text-foreground"} ${p.palette ? "text-base" : ""}`}
          style={{ ...line, numberOfLines: p.palette ? 2 : 1, lineHeight: p.palette ? 21 : undefined,
            color: p.playing ? p.palette?.primary.background : p.palette?.foreground }}>{p.track.title}</Text>
        <View class="flex-row items-center gap-1">
          <If when={!!p.palette && liked()}><Icon name="harmonyosHeartFill" class="size-3" tint={p.palette!.primary.background} /></If>
          <Text style={{ ...line, color: p.palette?.muted }} class="shrink text-xs text-muted-foreground">{[artistCredit(p.track.artists), p.sourceName].filter(Boolean).join(" · ")}</Text>
        </View>
      </View>
    </Pressable>
    <If when={!p.palette}>
      <IconAction title={"将" + p.track.title + "加入队列"} icon="playlist" press={() => void p.actions.append(p.track)} />
      <IconAction title={(liked() ? "取消喜欢" : "喜欢") + p.track.title} icon={liked() ? "harmonyosHeartFill" : "harmonyosHeart"} selected={liked()} press={() => p.actions.toggle(p.track)} />
    </If>
    <IconAction title={p.track.title + "的更多操作"} icon="more" tint={p.palette?.muted} press={() => p.actions.track.set(p.track)} />
  </View>;
}

/** Local destinations are editable collections across all sources, including newly created ones. */
export function TrackMenus(p: { actions: Actions; palette?: PlaylistDetailPalette; remove?: (track: HomeTrack) => void; queue: () => void }) {
  const a = p.actions, core = a.core, collections = mirrorCollections(core);
  const users = computed(() => collections.collections().filter(c => c.kind === "user"));
  const name = signal(""), creating = signal(false);
  const close = () => a.track.set(undefined);
  function act(work: (track: HomeTrack) => unknown, title: string) {
    const track = a.track()!;
    close(); void a.run(() => work(track), title);
  }
  function save(id: string) {
    const tracks = a.saving();
    core.collections.add(id, tracks); a.saving.set([]); creating.set(false);
    toast.show({ title: "已存入本地歌单", tone: "success" });
  }
  const likeTitle = () => a.liked().has(trackKey(a.track()!)) ? "取消喜欢" : "喜欢";
  const like = () => { a.toggle(a.track()!); close(); };
  const append = () => act(t => core.player.append([t]), "已加入队列");
  const next = () => act(t => core.player.playNext(t), "将于下一首播放");
  const pickPlaylist = () => { const track = a.track()!; close(); a.saving.set([track]); };
  const download = () => act(t => core.downloads.enqueue([t]), "已加入下载队列");
  const openQueue = () => { close(); p.queue(); };

  const heading = () => <View class="flex-row gap-3 items-center">
    <ShelfCover src={a.track()!.cover} class="size-11 rounded-(--radius-inset)" />
    <View class="flex-1 min-w-0"><Text class="font-semibold text-foreground" style={{ numberOfLines: 2 }}>{a.track()!.title}</Text>
      <Text class="text-xs text-muted-foreground">{artistCredit(a.track()!.artists)}</Text></View>
    <If when={!!p.palette}><IconAction title="关闭歌曲操作" icon="close" press={close} /></If>
  </View>;
  return <><Sheet open={!!a.track()} title="歌曲操作" close={close} customHeading={!!p.palette}>
    <If when={!!a.track()}><View class={p.palette ? "" : "gap-3"}>
      {heading()}
      <If when={!!p.palette} else={<>
        <View class="flex-row justify-between">
          <Button variant="secondary" title="下一首播放" onPress={next} />
          <Button variant="secondary" title={likeTitle()} onPress={like} />
          <Button variant="secondary" title="存入本地歌单" onPress={pickPlaylist} />
        </View>
        <Button title="加入队列" onPress={append} />
        <Button title="加入下载队列" onPress={download} />
        <Button title="查看播放队列" onPress={openQueue} />
      </>}>
        <SongCommand title="加入队列" icon="playlist" press={append} />
        <SongCommand title={likeTitle()} icon={a.liked().has(trackKey(a.track()!)) ? "harmonyosHeartFill" : "harmonyosHeart"} press={like} />
        <SongCommand title="下一首播放" icon="skipNext" press={next} />
        <SongCommand title="存入本地歌单" icon="plus" press={pickPlaylist} />
        <SongCommand title="加入下载队列" icon="download" press={download} />
        <SongCommand title="查看播放队列" icon="playlist" press={openQueue} />
      </If>
      <If when={!!p.remove}><Button title="从此歌单移除" variant="destructiveText" onPress={() => act(t => p.remove!(t), "已从歌单移除")} /></If>
    </View></If></Sheet>
    <Sheet list open={!!a.saving().length} title="存入本地歌单" close={() => { a.saving.set([]); creating.set(false); }}
      trailing={<Button title="关闭" onPress={() => { a.saving.set([]); creating.set(false); }} />}>
      <Button title="新建歌单" onPress={() => { name.set(""); creating.set(true); }} />
      <If when={creating()}><TextField title="歌单名称" value={name()} change={name.set} /><Button title="创建并存入" disabled={!name().trim()} onPress={() => save(core.collections.create(name().trim()))} /></If>
      <List class="flex-1" each={users()} estimatedItemSize={token("mobile-touch-target")} keyExtractor={c => c.id}>
        {c => <Button title={c().title} onPress={() => save(c().id)} />}</List>
    </Sheet></>;
}

function SongCommand(p: { title: string; icon: IconName; press: () => void }) {
  return <Pressable accessibilityLabel={p.title} onPress={p.press}
    class={`h-12 px-3 flex-row items-center gap-3 active:opacity-60 ${focus}`}>
    <Icon name={p.icon} class="size-(--mobile-track-play-icon-size)" />
    <Text class="text-(--mobile-playlist-title-size) text-foreground">{p.title}</Text>
  </Pressable>;
}
