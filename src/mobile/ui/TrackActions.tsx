import { computed, effect, List, pixelRatio, safeArea, signal, Text, token, View, windowSize, type SheetDetent, type Signal } from "nsh";
import { Button as Pressable, Input } from "nsh/base";
import type { Core } from "haiku/native";
import { artistCredit, type HomeTrack } from "../../state/home";
import { likedTracks, mirrorCollections } from "../../state/collections";
import { trackKey } from "../../state/playback";
import { errorMessage, toast } from "../../state/toasts";
import { focus } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { Sheet } from "./kit";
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

/** Optional album-level collection flow enabling instant save-to-audiobook alongside local playlists. */
export interface AlbumCollectTarget {
  open: Signal<boolean>;
  title: string;
  cover?: string;
  subtitle?: string;
  isAudiobook: () => boolean;
  toggleAudiobook: () => void;
  resolveTracks: () => Promise<HomeTrack[]>;
}

/** Local destinations are editable collections across all sources, including newly created ones. */
export function TrackMenus(p: {
  actions: Actions;
  palette?: PlaylistDetailPalette;
  albumCollect?: AlbumCollectTarget;
  remove?: (track: HomeTrack) => void;
  queue: () => void;
}) {
  const a = p.actions, core = a.core, collections = mirrorCollections(core);
  const users = computed(() => collections.collections().filter(c => c.kind === "user"));
  const name = signal(""), creating = signal(false), savingBusy = signal(false);
  // Keep the last opened track and pending batch mounted during exit slides so content never blanks out mid-close.
  const shown = signal<HomeTrack | undefined>(undefined);
  const shownSaving = signal<HomeTrack[]>([]);
  effect(() => { const current = a.track(); if (current) shown.set(current); });
  effect(() => { const batch = a.saving(); if (batch.length) shownSaving.set(batch); });
  const isAlbumCollect = () => !!p.albumCollect?.open();
  const saveOpen = () => a.saving().length > 0 || isAlbumCollect();
  const close = () => a.track.set(undefined);
  const closeSaving = () => {
    a.saving.set([]);
    p.albumCollect?.open.set(false);
    creating.set(false);
  };
  function act(work: (track: HomeTrack) => unknown, title: string) {
    const track = a.track();
    if (!track) return;
    close(); void a.run(() => work(track), title);
  }
  async function save(id: string) {
    if (savingBusy()) return;
    const fromAlbum = isAlbumCollect();
    const immediateTracks = a.saving();
    if (!fromAlbum && !immediateTracks.length) return;
    savingBusy.set(true);
    try {
      const tracks = fromAlbum ? await p.albumCollect!.resolveTracks() : immediateTracks;
      if (!tracks.length) return;
      core.collections.add(id, tracks);
      closeSaving();
      toast.show({ title: "已存入本地歌单", tone: "success" });
    } catch (e) {
      toast.show({ title: "存入失败", description: errorMessage(e), tone: "error" });
    } finally {
      savingBusy.set(false);
    }
  }
  async function createAndSave() {
    const title = name().trim();
    if (!title || savingBusy()) return;
    const fromAlbum = isAlbumCollect();
    const immediateTracks = a.saving();
    if (!fromAlbum && !immediateTracks.length) return;
    savingBusy.set(true);
    try {
      const tracks = fromAlbum ? await p.albumCollect!.resolveTracks() : immediateTracks;
      if (!tracks.length) return;
      const id = core.collections.create(title);
      core.collections.add(id, tracks);
      name.set("");
      closeSaving();
      toast.show({ title: "已存入本地歌单", tone: "success" });
    } catch (e) {
      toast.show({ title: "存入失败", description: errorMessage(e), tone: "error" });
    } finally {
      savingBusy.set(false);
    }
  }
  const activeTrack = () => a.track() ?? shown();
  const pendingSaving = () => a.saving().length ? a.saving() : shownSaving();
  const liked = () => !!activeTrack() && a.liked().has(trackKey(activeTrack()!));
  const like = () => { const track = a.track(); if (!track) return; a.toggle(track); close(); };
  const append = () => act(t => core.player.append([t]), "已加入队列");
  const next = () => act(t => core.player.playNext(t), "将于下一首播放");
  const pickPlaylist = () => { const track = a.track(); if (!track) return; close(); a.saving.set([track]); };
  const download = () => act(t => core.downloads.enqueue([t]), "已加入下载队列");
  const openQueue = () => { close(); p.queue(); };

  const sheetBg = () => p.palette?.background ?? token("background");
  const cardBg = () => p.palette?.secondary.background ?? token("mobile-group-surface");
  const iconChipBg = () => p.palette?.background ?? token("mobile-chip-surface");
  const fg = () => p.palette?.foreground ?? token("foreground");
  const muted = () => p.palette?.muted ?? token("muted-foreground");
  const divider = () => p.palette?.divider ?? token("border");
  const accentBg = () => p.palette?.primary.background ?? token("primary");
  const accentFg = () => p.palette?.primary.foreground ?? token("primary-foreground");
  const accentInk = () => p.palette?.accentInk ?? token("primary");
  const accentSoftBg = () => p.palette?.playingRow ?? token("primary-soft");
  const likeInk = () => p.palette?.accentInk ?? token("destructive");
  const likeBg = () => p.palette?.playingRow ?? (token("destructive").slice(0, 7) + "1a");
  // Concrete height detent lets the sheet know its exact bounds before frame 0, eliminating layout-jump flicker.
  const menuDetent = computed(() => ({ height: (p.remove ? 430 : 366) + safeArea().bottom }));
  const saveDetents = computed<SheetDetent[]>(() => {
    const contentHeight = 224 + Math.max(1, users().length) * 74;
    const initial = Math.min(Math.max(324, contentHeight), Math.round(windowSize().height * 0.62)) + safeArea().bottom;
    return [{ height: initial }, "large"];
  });
  const audiobookSaved = () => !!p.albumCollect?.isAudiobook();
  const savingTitle = () => isAlbumCollect() ? "收藏专辑" : "存入本地歌单";
  const savingCover = () => isAlbumCollect() ? (p.albumCollect?.cover ?? pendingSaving()[0]?.cover) : pendingSaving()[0]?.cover;
  const savingSubtitle = () => {
    if (isAlbumCollect()) {
      return [p.albumCollect?.title, p.albumCollect?.subtitle].filter(Boolean).join(" · ");
    }
    const batch = pendingSaving();
    if (!batch.length) return "";
    if (batch.length === 1) {
      const first = batch[0];
      return [first.title, artistCredit(first.artists)].filter(Boolean).join(" · ");
    }
    return `已选 ${batch.length} 首歌曲`;
  };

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
    <Sheet list customHeading open={saveOpen()} title={savingTitle()} detents={saveDetents()} surfaceColor={sheetBg()} close={closeSaving}>
      <View class="shrink-0 pt-6 pb-3.5 flex-row items-center gap-3">
        <View style={{
          borderRadius: 11,
          boxShadow: [{ x: 0, y: 3, blur: 10, color: p.palette?.coverShadow ?? token("mobile-cover-shadow") }],
        }}>
          <View class="size-11 rounded-[11px] overflow-hidden"
            style={{ borderWidth: 1 / pixelRatio(), borderColor: p.palette?.coverBorder ?? divider() }}>
            <ShelfCover src={savingCover()} class="size-full" />
          </View>
        </View>
        <View class="flex-1 min-w-0 gap-0.5">
          <Text role="header" class="font-semibold" style={{ color: fg(), fontSize: 16, lineHeight: 21, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {savingTitle()}
          </Text>
          <If when={!!savingSubtitle()}>
            <Text class="text-xs" style={{ color: muted(), numberOfLines: 1, textOverflow: "ellipsis", fontVariant: ["tabular-nums"] }}>
              {savingSubtitle()}
            </Text>
          </If>
        </View>
        <Pressable accessibilityLabel="关闭收藏抽屉" onPress={closeSaving} hitSlop={6}
          class={`size-8 shrink-0 rounded-full items-center justify-center active:opacity-60 ${focus}`}
          style={{ backgroundColor: cardBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
          <Icon name="close" class="size-3.5" tint={muted()} />
        </Pressable>
      </View>

      <If when={creating()} else={
        <If when={isAlbumCollect()} else={
          <View class="shrink-0 mb-4 rounded-2xl overflow-hidden"
            style={{ backgroundColor: cardBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
            <Pressable accessibilityLabel="新建本地歌单" disabled={savingBusy()} onPress={() => { name.set(""); creating.set(true); }}
              class={`min-h-[62px] px-3 py-2.5 flex-row items-center gap-3 active:opacity-60 disabled:opacity-40 ${focus}`}>
              <View class="size-11 shrink-0 rounded-xl items-center justify-center"
                style={{ backgroundColor: iconChipBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
                <Icon name="plus" class="size-[18px]" tint={accentInk()} />
              </View>
              <View class="flex-1 min-w-0 gap-0.5">
                <Text class="text-[15px] font-semibold" style={{ color: fg(), numberOfLines: 1 }}>新建本地歌单</Text>
                <Text class="text-xs" style={{ color: muted(), numberOfLines: 1 }}>创建后自动存入当前所选歌曲</Text>
              </View>
              <Icon name="right" class="size-3.5 opacity-55" tint={muted()} />
            </Pressable>
          </View>
        }>
          <View class="shrink-0 mb-3.5 flex-row items-center gap-2.5">
            <Pressable accessibilityLabel={audiobookSaved() ? "已存入有声书，点击移出" : "存入有声书"}
              onPress={() => { p.albumCollect?.toggleAudiobook(); closeSaving(); }}
              class={`flex-1 h-[50px] px-3 rounded-2xl flex-row items-center justify-center gap-2 active:opacity-65 ${focus}`}
              style={{
                backgroundColor: audiobookSaved() ? accentSoftBg() : cardBg(),
                borderWidth: 1 / pixelRatio(),
                borderColor: audiobookSaved() ? accentInk().slice(0, 7) + "40" : divider(),
              }}>
              <Icon name={audiobookSaved() ? "bookmarkCheck" : "bookmark"} class="size-4 shrink-0" tint={accentInk()} />
              <Text class="text-[14px] font-semibold" style={{ color: audiobookSaved() ? accentInk() : fg(), numberOfLines: 1 }}>
                {audiobookSaved() ? "已存有声书" : "存入有声书"}
              </Text>
            </Pressable>
            <Pressable accessibilityLabel="新建本地歌单" disabled={savingBusy()} onPress={() => { name.set(""); creating.set(true); }}
              class={`flex-1 h-[50px] px-3 rounded-2xl flex-row items-center justify-center gap-2 active:opacity-60 disabled:opacity-40 ${focus}`}
              style={{ backgroundColor: cardBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
              <Icon name="plus" class="size-4 shrink-0" tint={accentInk()} />
              <Text class="text-[14px] font-semibold" style={{ color: fg(), numberOfLines: 1 }}>新建本地歌单</Text>
            </Pressable>
          </View>
        </If>
      }>
        <View class="shrink-0 mb-4 rounded-2xl overflow-hidden"
          style={{ backgroundColor: cardBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
          <View class="p-3.5 gap-3">
            <View class="flex-row items-center justify-between">
              <Text class="text-xs font-semibold" style={{ color: muted() }}>新建本地歌单</Text>
              <Pressable accessibilityLabel="取消新建歌单" disabled={savingBusy()} onPress={() => { creating.set(false); name.set(""); }} hitSlop={8}
                class={`h-6 justify-center active:opacity-60 disabled:opacity-40 ${focus}`}>
                <Text class="text-xs font-medium" style={{ color: muted() }}>取消</Text>
              </Pressable>
            </View>
            <Input accessibilityLabel="歌单名称" placeholder="输入歌单名称" value={name()} disabled={savingBusy()}
              autoCapitalize="none" autoCorrect={false} returnKeyType="done"
              onChange={e => name.set(e.value)} onSubmit={() => void createAndSave()}
              class="h-11 rounded-xl px-3.5 text-sm"
              style={{
                backgroundColor: iconChipBg(),
                color: fg(),
                borderWidth: 1 / pixelRatio(),
                borderColor: divider(),
              }} />
            <Pressable accessibilityLabel="创建并存入" disabled={!name().trim() || savingBusy()} onPress={() => void createAndSave()}
              class={`h-11 rounded-full items-center justify-center active:opacity-70 disabled:opacity-40 ${focus}`}
              style={{ backgroundColor: accentBg() }}>
              <Text class="text-sm font-semibold" style={{ color: accentFg() }}>{savingBusy() ? "正在存入…" : "创建并存入"}</Text>
            </Pressable>
          </View>
        </View>
      </If>

      <If when={!creating()}>
        <If when={users().length > 0} else={
          <View class="flex-1 items-center justify-center py-6 gap-1">
            <Text class="text-sm font-medium" style={{ color: muted() }}>还没有本地歌单</Text>
            <Text class="text-xs opacity-75" style={{ color: muted() }}>点击上方新建一个，跨来源收藏喜欢的歌</Text>
          </View>
        }>
          <View class="shrink-0 px-1 mb-2 flex-row items-center justify-between">
            <Text role="header" class="text-xs font-medium" style={{ color: muted() }}>我的本地歌单</Text>
            <Text class="text-xs" style={{ color: muted(), fontVariant: ["tabular-nums"] }}>{users().length} 个</Text>
          </View>
          <List class="flex-1" each={users()} estimatedItemSize={72} keyExtractor={c => c.id}>
            {c => {
              const covers = computed(() => { collections.revision(); return core.collections.artwork(c().id, true); });
              const sources = computed(() => { collections.revision(); return core.collections.sources(c().id).length; });
              const meta = () => {
                const count = c().trackCount;
                if (!count) return "空歌单";
                return sources() > 0 ? `${count} 首 · ${sources()} 个来源` : `${count} 首`;
              };
              return <Pressable accessibilityLabel={`存入${c().title}，${meta()}`} disabled={savingBusy()} onPress={() => void save(c().id)}
                class={`mb-2 min-h-[64px] rounded-2xl px-3 py-2.5 flex-row items-center gap-3 active:opacity-65 disabled:opacity-40 ${focus}`}
                style={{ backgroundColor: cardBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
                <PlaylistThumb covers={covers()} bg={iconChipBg()} muted={muted()} border={divider()} />
                <View class="flex-1 min-w-0 gap-0.5">
                  <Text class="text-[15px] font-semibold" style={{ color: fg(), numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {c().title}
                  </Text>
                  <Text class="text-xs" style={{ color: muted(), numberOfLines: 1, textOverflow: "ellipsis", fontVariant: ["tabular-nums"] }}>
                    {meta()}
                  </Text>
                </View>
                <View class="size-8 shrink-0 rounded-full items-center justify-center"
                  style={{ backgroundColor: iconChipBg(), borderWidth: 1 / pixelRatio(), borderColor: divider() }}>
                  <Icon name="plus" class="size-3.5" tint={accentInk()} />
                </View>
              </Pressable>;
            }}
          </List>
        </If>
      </If>
    </Sheet></>;
}

function PlaylistThumb(p: { covers: (string | null)[]; bg: string; muted: string; border: string }) {
  return <View class="size-11 shrink-0 rounded-xl overflow-hidden items-center justify-center"
    style={{ backgroundColor: p.bg, borderWidth: 1 / pixelRatio(), borderColor: p.border }}>
    <If when={p.covers.length >= 4} else={
      <If when={!!p.covers[0]} else={<Icon name="playlist" class="size-[18px] opacity-70" tint={p.muted} />}>
        <ShelfCover src={p.covers[0]} class="size-full" />
      </If>
    }>
      <View class="size-full">
        <Each of={[0, 2]}>{start =>
          <View class="flex-1 flex-row gap-px">
            <Each of={[0, 1]}>{i => <ShelfCover class="flex-1 h-full" src={p.covers[start() + i()]} />}</Each>
          </View>
        }</Each>
      </View>
    </If>
  </View>;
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
