import { homeContentInset, type HomeScroll, homeScrollThrottle } from "../ui/homeScroll";
import { colorScheme, computed, createAnimatedValue, List, signal, Text, token, View } from "nsh";
import { Button as Pressable } from "nsh/base";
import type { Core } from "haiku/native";
import { mirrorCollections } from "../../state/collections";
import type { HomeTrack } from "../../state/home";
import { errorMessage, toast } from "../../state/toasts";
import { sourceIdentity, type PluginSnapshot } from "../../state/plugins";
import { trackKey, usePlayingKey } from "../../state/playback";
import type { MobileRoute } from "../tabs";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { playlistAccent } from "../../ui/theme";
import { Button, ConfirmDialog, ListMessage, Sheet, TextField } from "../ui/kit";
import { playlistDetailPalette } from "../ui/detailPalette";
import { DetailHero, DetailStickyBar, HeroAction } from "../ui/DetailHero";
import { DetailSong, TrackMenus, trackActions } from "../ui/TrackActions";
import { ShelfCover } from "../ui/ShelfCover";

function Mosaic(p: { covers: (string | null)[]; class: string }) {
  return <View class={p.class + " overflow-hidden bg-muted"}><If when={p.covers.length >= 4} else={<ShelfCover src={p.covers[0]} class="size-full" />}>
    <Each of={[0, 2]}>{start => <View class="flex-1 flex-row gap-px"><Each of={[0, 1]}>{i => <ShelfCover class="flex-1 h-full" src={p.covers[start() + i()]} />}</Each></View>}</Each>
  </If></View>;
}
function NameSheet(p: { title: string; open: boolean; value: string; change: (s: string) => void; confirm: string; accept: () => void; close: () => void }) {
  return <Sheet open={p.open} title={p.title} close={p.close}>
    <TextField title="歌单名称" placeholder="输入歌单名称" value={p.value} change={p.change} />
    <Button title={p.confirm} disabled={!p.value.trim()} variant="primary" onPress={p.accept} />
  </Sheet>;
}

/** Local playlists span all providers and stay available when a source disconnects. */
export function FavoritesPage(p: { scroll: HomeScroll; core: Core; bottom: number; push: (r: MobileRoute) => void }) {
  const mirror = mirrorCollections(p.core), service = p.core.collections;
  const items = computed(() => mirror.collections().filter(c => c.kind !== "plugin"));
  const name = signal(""), creating = signal(false);
  const open = (id: string, title: string) => p.push({ kind: "local", id, title });
  return <View class="flex-1"><List scrollValue={p.scroll.y} onScroll={p.scroll.onScroll} scrollEventThrottle={homeScrollThrottle} class="flex-1" each={items()} keyExtractor={c => c.id}
    estimatedItemSize={token("mobile-local-row")} contentStyle={{ paddingTop: homeContentInset(),
      paddingBottom: p.bottom + token("mobile-touch-target") + token("mobile-card-gap") }}>
    {c => {
      const covers = computed(() => { mirror.revision(); return service.artwork(c().id, true); });
      const sources = computed(() => { mirror.revision(); return service.sources(c().id).length; });
      return <Pressable class="mx-(--mobile-page-inset) h-(--mobile-local-row) flex-row gap-3 items-center active:opacity-60" accessibilityLabel={c().title}
        onPress={() => open(c().id, c().title)}>
        <Mosaic class="size-(--mobile-local-cover) rounded-lg" covers={covers()} />
        <View class="flex-1 min-w-0 gap-1"><Text class="font-semibold text-foreground">{c().title}</Text>
          <Text class="text-xs text-muted-foreground">{c().trackCount + " 首 · " + sources() + " 个来源"}</Text></View><Icon name="right" small color="muted-foreground" /></Pressable>;
    }}</List>
    <Pressable accessibilityLabel="新建歌单" style={{ bottom: p.bottom }}
      class={`absolute right-(--mobile-page-inset) size-(--mobile-touch-target) rounded-full bg-primary items-center justify-center active:opacity-60 ${focus}`}
      onPress={() => { name.set(""); creating.set(true); }}>
      <Icon name="plus" color="primary-foreground" />
    </Pressable>
    <NameSheet title="新建本地歌单" open={creating()} value={name()} change={name.set} close={() => creating.set(false)} confirm="创建歌单"
      accept={() => { const title = name().trim(), id = service.create(title); creating.set(false); open(id, title); }} />
  </View>;
}

/** Likes and editable playlists use the same virtual detail list and live Core identities. */
export function LocalDetailPage(p: { core: Core; snapshot: PluginSnapshot; id: string; bottom: number; back: () => void; queue: () => void; search: () => void }) {
  const service = p.core.collections, mirror = mirrorCollections(p.core), actions = trackActions(p.core);
  const item = computed(() => mirror.collections().find(c => c.id === p.id));
  const tracks = computed(() => { mirror.revision(); return item() ? service.tracks(p.id) as HomeTrack[] : []; });
  const covers = computed(() => { mirror.revision(); return item() ? service.artwork(p.id) : []; });
  const sourceCount = computed(() => { mirror.revision(); return item() ? service.sources(p.id).length : 0; });
  const accent = playlistAccent(p.core, () => covers()[0] ?? undefined, () => tracks()[0]?.source, "all");
  const palette = computed(() => playlistDetailPalette(accent()?.primary, colorScheme() === "dark"));
  const playing = usePlayingKey(p.core), scroll = createAnimatedValue(0);
  const panel = signal<"edit" | "rename" | "delete" | null>(null), name = signal("");
  const close = () => panel.set(null);
  function play(index: number) {
    void p.core.player.play(tracks(), index).catch(e => toast.show({ title: "播放失败", description: errorMessage(e), tone: "error" }));
  }
  return <View class="flex-1" style={{ backgroundColor: palette().background }}><List class="flex-1" scrollValue={scroll} each={tracks()} keyExtractor={trackKey}
    estimatedItemSize={56} contentStyle={{ paddingBottom: p.bottom }}
    header={<View><DetailHero title={item()?.title ?? ""} origin={item()?.kind === "liked" ? "喜欢列表" : "本地歌单"} count={tracks().length + " 首 · " + sourceCount() + " 个来源"}
      description={item()?.description} palette={palette()} art={<Mosaic covers={covers()} class="absolute inset-0" />}>
      <HeroAction title="播放全部" icon="play" colors={palette().primary} disabled={!tracks().length} onPress={() => play(0)} />
      <If when={item()?.kind === "user"}>
        <HeroAction title="添加歌曲" icon="plus" colors={palette().secondary} onPress={p.search} />
        <HeroAction iconOnly title="管理歌单" icon="more" colors={palette().secondary} onPress={() => panel.set("edit")} />
      </If>
    </DetailHero><If when={!tracks().length}><ListMessage title="还没有歌曲" note={item()?.kind === "liked" ? "点歌曲旁的爱心即可收藏" : "搜索歌曲，或从歌曲菜单存入此歌单"} /></If></View>}>
    {(t, i) => <DetailSong palette={palette()} showCover sourceName={sourceIdentity(p.snapshot, t().source).title} actions={actions} track={t()} index={i()} playing={playing() === trackKey(t())} play={() => play(i())} />}
  </List><DetailStickyBar title={item()?.title ?? ""} scroll={scroll} palette={palette()} back={p.back} />
  <TrackMenus palette={palette()} actions={actions} queue={p.queue} remove={t => service.remove(p.id, [trackKey(t)])} />
  <Sheet open={panel() === "edit"} title="管理本地歌单" close={close}>
    <Button title="重命名" onPress={() => { name.set(item()!.title); panel.set("rename"); }} />
    <Button title="删除歌单" variant="destructiveText" onPress={() => panel.set("delete")} /></Sheet>
  <NameSheet open={panel() === "rename"} title="重命名歌单" confirm="保存名称" value={name()} change={name.set} close={close}
    accept={() => { service.rename(p.id, name().trim(), item()!.description); close(); }} />
  <ConfirmDialog open={panel() === "delete"} title="删除歌单？" note={item()?.title ?? ""} confirm="删除" close={close}
    accept={() => { close(); service.delete(p.id); p.back(); }} />
  </View>;
}
