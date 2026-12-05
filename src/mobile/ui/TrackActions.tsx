import { computed, effect, List, pixelRatio, safeArea, signal, Text, token, View } from "nsh";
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
import { QualityBadge } from "./TrackRow";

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

/** Detail rows show crisp tabular indices, optional covers, quality pills and a single overflow menu. */
export function DetailSong(p: {
  track: HomeTrack; sourceName?: string; palette?: PlaylistDetailPalette; showCover?: boolean;
  index: number; playing: boolean; actions: Actions; play: () => void;
}) {
  const liked = () => p.actions.liked().has(trackKey(p.track));
  const line = { numberOfLines: 1, textOverflow: "ellipsis" } as const;
  const dividerInset = () => p.showCover ? 104 : 60;
  return <View>
    <If when={p.index > 0 && !p.playing}>
      <View style={{ marginLeft: dividerInset(), marginRight: token("mobile-page-inset"), height: 1 / pixelRatio(), backgroundColor: p.palette?.divider ?? token("border") }} />
    </If>
    <View class="mx-3 pl-2 pr-0.5 rounded-xl flex-row items-center min-h-14"
      style={{ backgroundColor: p.playing ? p.palette?.playingRow ?? token("selection") : undefined }}>
      <Pressable accessibilityLabel={"播放" + p.track.title} onPress={p.play}
        class={`flex-1 self-stretch min-w-0 flex-row items-center py-2 active:opacity-60 ${focus}`}>
        <View class={`${p.showCover ? "w-7" : "w-8"} shrink-0 items-center justify-center`}>
          <If when={p.playing} else={
            <Text class="text-xs font-medium tabular-nums text-muted-foreground" style={{ color: p.palette?.muted }}>
              {p.showCover ? String(p.index + 1) : String(p.index + 1).padStart(2, "0")}
            </Text>
          }>
            <Icon name="nowPlaying" class="size-3.5" color="primary" tint={p.palette?.accentInk} />
          </If>
        </View>
        <If when={!!p.showCover}>
          <ShelfCover src={p.track.cover} class="ml-1 size-10.5 rounded-lg" />
        </If>
        <View class={`flex-1 min-w-0 ${p.showCover ? "ml-3" : "ml-2"} mr-1 gap-1`}>
          <Text class={p.playing ? "font-semibold text-primary" : "font-medium text-foreground"}
            style={{ ...line, fontSize: 15, lineHeight: 20, color: p.playing ? p.palette?.accentInk : p.palette?.foreground }}>
            {p.track.title}
          </Text>
          <View class="flex-row items-center gap-1.5">
            <If when={liked()}><Icon name="harmonyosHeartFill" class="size-3 shrink-0" color="primary" tint={p.palette?.accentInk} /></If>
            <QualityBadge quality={p.track.quality?.[0]} />
            <Text style={{ ...line, color: p.palette?.muted }} class="flex-1 min-w-0 text-xs text-muted-foreground">
              {[artistCredit(p.track.artists), p.sourceName].filter(Boolean).join(" · ")}
            </Text>
          </View>
        </View>
      </Pressable>
      <IconAction title={p.track.title + "的更多操作"} icon="more" tint={p.palette?.muted} press={() => p.actions.track.set(p.track)} />
    </View>
  </View>;
}

/** Local destinations are editable collections across all sources, including newly created ones. */
export function TrackMenus(p: { actions: Actions; palette?: PlaylistDetailPalette; remove?: (track: HomeTrack) => void; queue: () => void }) {
  const a = p.actions, core = a.core, collections = mirrorCollections(core);
  const users = computed(() => collections.collections().filter(c => c.kind === "user"));
  const name = signal(""), creating = signal(false);
  // Keep the last opened track mounted during the sheet's exit slide so content never blanks out mid-close.
  const shown = signal<HomeTrack | undefined>(undefined);
  effect(() => { const current = a.track(); if (current) shown.set(current); });
  const close = () => a.track.set(undefined);
  function act(work: (track: HomeTrack) => unknown, title: string) {
    const track = a.track();
    if (!track) return;
    close(); void a.run(() => work(track), title);
  }
  function save(id: string) {
    const tracks = a.saving();
    core.collections.add(id, tracks); a.saving.set([]); creating.set(false);
    toast.show({ title: "已存入本地歌单", tone: "success" });
  }
  const activeTrack = () => a.track() ?? shown();
  const liked = () => !!activeTrack() && a.liked().has(trackKey(activeTrack()!));
  const like = () => { const track = a.track(); if (!track) return; a.toggle(track); close(); };
  const append = () => act(t => core.player.append([t]), "已加入队列");
  const next = () => act(t => core.player.playNext(t), "将于下一首播放");
  const pickPlaylist = () => { const track = a.track(); if (!track) return; close(); a.saving.set([track]); };
  const download = () => act(t => core.downloads.enqueue([t]), "已加入下载队列");
  const openQueue = () => { close(); p.queue(); };

  const sheetBg = () => p.palette?.background ?? token("background");
  const cardBg = () => p.palette?.secondary.background ?? token("mobile-search-surface");
  const iconChipBg = () => p.palette?.background ?? token("background");
  const fg = () => p.palette?.foreground ?? token("foreground");
  const muted = () => p.palette?.muted ?? token("muted-foreground");
  const divider = () => p.palette?.divider ?? token("border");
  const likeInk = () => p.palette?.accentInk ?? token("destructive");
  const likeBg = () => p.palette?.playingRow ?? (token("destructive").slice(0, 7) + "1a");
  // Concrete height detent lets the sheet know its exact bounds before frame 0, eliminating layout-jump flicker.
  const menuDetent = computed(() => ({ height: (p.remove ? 430 : 366) + safeArea().bottom }));

  return <><Sheet open={!!a.track()} title="歌曲操作" close={close} customHeading fixedDetent={menuDetent()} hideCancel surfaceColor={sheetBg()}>
    <If when={!!activeTrack()}><View>
      <View class="flex-row items-center gap-3.5 px-1">
        <View style={{
          borderRadius: 12,
          boxShadow: [{ x: 0, y: 4, blur: 12, color: p.palette?.coverShadow ?? token("mobile-cover-shadow") }],
        }}>
          <View class="size-[52px] rounded-xl overflow-hidden" style={{ borderWidth: 1 / pixelRatio(), borderColor: p.palette?.coverBorder ?? divider() }}>
            <ShelfCover src={activeTrack()!.cover} class="size-full" />
          </View>
        </View>
        <View class="flex-1 min-w-0 gap-1">
          <Text class="font-semibold" style={{ color: fg(), fontSize: 15.5, lineHeight: 20, numberOfLines: 2, textOverflow: "ellipsis" }}>
            {activeTrack()!.title}
          </Text>
          <View class="flex-row items-center gap-1.5">
            <QualityBadge quality={activeTrack()!.quality?.[0]} />
            <Text class="flex-1 min-w-0 text-xs" style={{ color: muted(), numberOfLines: 1, textOverflow: "ellipsis" }}>
              {artistCredit(activeTrack()!.artists)}
            </Text>
          </View>
        </View>
        <Pressable accessibilityLabel="关闭歌曲操作" onPress={close} hitSlop={6}
          class={`size-8 shrink-0 rounded-full items-center justify-center active:opacity-60 ${focus}`}
          style={{ backgroundColor: cardBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
          <Icon name="close" class="size-3.5" tint={muted()} />
        </Pressable>
      </View>

      <View class="mt-4 flex-row gap-2.5">
        <QuickActionTile title="下一首播放" icon="skipNext" bg={cardBg()} fg={fg()} border={divider()} press={next} />
        <QuickActionTile title={liked() ? "已喜欢" : "喜欢"} icon={liked() ? "harmonyosHeartFill" : "harmonyosHeart"}
          selected={liked()} bg={liked() ? likeBg() : cardBg()} fg={liked() ? likeInk() : fg()}
          border={liked() ? likeInk().slice(0, 7) + "33" : divider()} press={like} />
        <QuickActionTile title="存入歌单" icon="plus" bg={cardBg()} fg={fg()} border={divider()} press={pickPlaylist} />
      </View>

      <View class="mt-3 rounded-2xl overflow-hidden" style={{ backgroundColor: cardBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
        <SongCommand title="加入播放队列" icon="playlist" fg={fg()} iconBg={iconChipBg()} press={append} />
        <View style={{ marginLeft: 56, height: 1 / pixelRatio(), backgroundColor: divider() }} />
        <SongCommand title="加入下载队列" icon="download" fg={fg()} iconBg={iconChipBg()} press={download} />
        <View style={{ marginLeft: 56, height: 1 / pixelRatio(), backgroundColor: divider() }} />
        <SongCommand title="查看播放队列" icon="harmonyosDotGrid1x2" fg={fg()} muted={muted()} iconBg={iconChipBg()} chevron press={openQueue} />
      </View>

      <If when={!!p.remove}>
        <View class="mt-3 rounded-2xl overflow-hidden" style={{ backgroundColor: cardBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
          <SongCommand title="从此歌单移除" icon="trash" fg={token("destructive")} iconBg={token("destructive").slice(0, 7) + "1a"}
            press={() => act(t => p.remove!(t), "已从歌单移除")} />
        </View>
      </If>
    </View></If></Sheet>
    <Sheet list open={!!a.saving().length} title="存入本地歌单" surfaceColor={sheetBg()} close={() => { a.saving.set([]); creating.set(false); }}
      trailing={<Button title="关闭" onPress={() => { a.saving.set([]); creating.set(false); }} />}>
      <Button title="新建歌单" onPress={() => { name.set(""); creating.set(true); }} />
      <If when={creating()}><TextField title="歌单名称" value={name()} change={name.set} /><Button title="创建并存入" disabled={!name().trim()} onPress={() => save(core.collections.create(name().trim()))} /></If>
      <List class="flex-1" each={users()} estimatedItemSize={token("mobile-touch-target")} keyExtractor={c => c.id}>
        {c => <Button title={c().title} onPress={() => save(c().id)} />}</List>
    </Sheet></>;
}

function QuickActionTile(p: {
  title: string; icon: IconName; selected?: boolean; bg: string; fg: string; border: string; press: () => void;
}) {
  return <Pressable accessibilityLabel={p.title} selected={p.selected} onPress={p.press}
    class={`flex-1 min-h-[68px] py-3 px-2 rounded-2xl items-center justify-center gap-1.5 active:opacity-65 ${focus}`}
    style={{ backgroundColor: p.bg, borderWidth: 1 / pixelRatio(), borderColor: p.border }}>
    <Icon name={p.icon} class="size-5" tint={p.fg} />
    <Text class="text-xs font-medium" style={{ color: p.fg, numberOfLines: 1 }}>{p.title}</Text>
  </Pressable>;
}

function SongCommand(p: {
  title: string; icon: IconName; fg: string; muted?: string; iconBg: string; chevron?: boolean; press: () => void;
}) {
  return <Pressable accessibilityLabel={p.title} onPress={p.press}
    class={`min-h-[52px] px-3.5 flex-row items-center gap-3 active:opacity-60 ${focus}`}>
    <View class="size-8 shrink-0 rounded-[10px] items-center justify-center" style={{ backgroundColor: p.iconBg }}>
      <Icon name={p.icon} class="size-4" tint={p.fg} />
    </View>
    <Text class="flex-1 text-[15px] font-medium" style={{ color: p.fg, numberOfLines: 1, textOverflow: "ellipsis" }}>{p.title}</Text>
    <If when={!!p.chevron}><Icon name="right" class="size-3.5 opacity-55" tint={p.muted ?? p.fg} /></If>
  </Pressable>;
}
