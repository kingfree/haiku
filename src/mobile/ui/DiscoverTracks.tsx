import { colorScheme, computed, List, pixelRatio, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { artistCredit, type HomeTrack } from "../../state/home";
import { trackKey } from "../../state/playback";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { coverElevation, ShelfCover } from "./ShelfCover";
import { QualityBadge } from "./TrackRow";

const rowsPerColumn = 3;
const ROW_HEIGHT = 64;
const POSTER_WIDTH = 152;
const POSTER_HEIGHT = 196;
const POSTER_GAP = 12;

function AmbientTrackRow(p: {
  track: HomeTrack; playing: boolean; disabled: boolean; divider: boolean; dark: boolean; onPlay: () => void;
}) {
  const artist = () => artistCredit(p.track.artists);
  const badge = () => p.track.quality?.[0];
  return <View class="px-3.5">
    <If when={p.divider}>
      <View class="ml-[60px]" style={{
        height: 1 / pixelRatio(),
        backgroundColor: p.dark ? "#ffffff12" : "#2118140f",
      }} />
    </If>
    <Button accessibilityLabel={`播放${p.track.title}`} disabled={p.disabled}
      onPress={() => { Haptics.impact("light"); p.onPlay(); }}
      class={`flex-row items-center gap-3 active:opacity-65 disabled:opacity-40 ${focus}`}
      style={{ height: ROW_HEIGHT }}>
      <View class="size-12 shrink-0 rounded-[12px] overflow-hidden"
        style={{ borderWidth: 1 / pixelRatio(), borderColor: p.dark ? "#ffffff1a" : "#21181412" }}>
        <ShelfCover src={p.track.cover} class="size-12 rounded-[12px]" />
        <If when={p.playing}>
          <View class="absolute inset-0 rounded-[12px] items-center justify-center pointer-events-none"
            style={{ backgroundColor: "#0000005c" }}>
            <Icon name="nowPlaying" class="size-4" color="cover-foreground" />
          </View>
        </If>
      </View>
      <View class="flex-1 min-w-0 gap-1">
        <Text class={p.playing ? "font-semibold text-primary" : "font-semibold text-foreground"}
          style={{ fontSize: 14.5, lineHeight: 19, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {p.track.title}
        </Text>
        <View class="flex-row items-center gap-1.5 min-w-0">
          <If when={!!badge()}><QualityBadge quality={badge()} /></If>
          <Text class="flex-1 min-w-0 text-xs text-muted-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>
            {artist()}
          </Text>
        </View>
      </View>
      <View class="size-[34px] shrink-0 rounded-full items-center justify-center"
        style={{
          backgroundColor: p.playing ? token("primary") : (p.dark ? "#ffffff16" : "#ffffffeb"),
          borderWidth: p.playing ? 0 : 1 / pixelRatio(),
          borderColor: p.dark ? "#ffffff28" : "#21181416",
        }}>
        <Icon name={p.playing ? "nowPlaying" : "play"}
          class="size-3.5"
          color={p.playing ? "primary-foreground" : "foreground"} />
      </View>
    </Button>
  </View>;
}

/**
 * Renders track shelves in two alternating editorial forms locked to the 16pt page grid:
 * elevated 3-song cards with aligned columns, or full-bleed poster strips.
 * Keeps scrolling items free of backdrop-filter blur passes to hold 60/120fps on Android.
 */
export function DiscoverTracks(props: {
  tracks: HomeTrack[]; width: number; playingKey: string; busy: boolean;
  variant?: "ambient" | "poster";
  play: (index: number) => void;
}) {
  const starts = computed(() => Array.from({ length: Math.ceil(props.tracks.length / rowsPerColumn) },
    (_, index) => index * rowsPerColumn));
  const cardWidth = () => Math.max(0, props.width - token("mobile-page-inset") - 36);
  const stride = () => cardWidth() + 12;
  const dark = () => colorScheme() === "dark";

  return <If when={props.variant === "poster"} else={
    <View style={{ height: rowsPerColumn * ROW_HEIGHT + 24 }}>
      <If when={cardWidth() > 0}>
        <List horizontal scrollbar={false} class="flex-1" each={starts()} keyExtractor={String}
          estimatedItemSize={cardWidth() + 12} snapToInterval={stride()} disableIntervalMomentum
          contentStyle={{ gap: 12, paddingLeft: token("mobile-page-inset"), paddingRight: 36, paddingTop: 2, paddingBottom: 10 }}>
          {start => {
            const slice = () => props.tracks.slice(start(), start() + rowsPerColumn);
            return <View class="shrink-0 rounded-[20px] overflow-hidden py-1.5"
              style={{
                width: cardWidth(),
                backgroundColor: dark() ? "#ffffff12" : "#f3efede0",
                borderWidth: 1 / pixelRatio(),
                borderColor: dark() ? "#ffffff24" : "#2118141a",
                boxShadow: [{ x: 0, y: 4, blur: 14, color: dark() ? "#00000040" : "#21181412" }],
              }}>
              <Each of={slice()}>{(track, index) => {
                const key = computed(() => trackKey(track()));
                return <AmbientTrackRow track={track()} divider={index() > 0} dark={dark()}
                  playing={props.playingKey === key()} disabled={props.busy}
                  onPlay={() => props.play(start() + index())} />;
              }}</Each>
            </View>;
          }}
        </List>
      </If>
    </View>
  }>
    <View style={{ height: POSTER_HEIGHT + 12 }}>
      <List horizontal scrollbar={false} class="flex-1" each={props.tracks} keyExtractor={trackKey}
        estimatedItemSize={POSTER_WIDTH + POSTER_GAP}
        contentStyle={{ gap: POSTER_GAP, paddingLeft: token("mobile-page-inset"), paddingRight: token("mobile-page-inset"), paddingTop: 2, paddingBottom: 10 }}>
        {(track, index) => {
          const playing = () => props.playingKey === trackKey(track());
          const badge = () => track().quality?.[0];
          return <View class="relative shrink-0 rounded-[18px]"
            style={{ width: POSTER_WIDTH, height: POSTER_HEIGHT, ...coverElevation() }}>
            <View class="absolute inset-0 rounded-[18px] overflow-hidden">
              <ShelfCover src={track().cover} class="absolute inset-0" />
              <View class="absolute inset-x-0 top-0 pointer-events-none"
                style={{ height: "34%", backgroundImage: "linear-gradient(to bottom, #0000004d, #00000000)" }} />
              <View class="absolute inset-x-0 bottom-0 pointer-events-none"
                style={{ height: "68%", backgroundImage: "linear-gradient(to top, #000000db 0%, #00000073 48%, #00000000 100%)" }} />
              <View class="absolute inset-0 rounded-[18px] pointer-events-none"
                style={{ borderWidth: 1, borderColor: token("mobile-hero-edge") }} />
            </View>
            <Button accessibilityLabel={`播放${track().title}`} disabled={props.busy}
              onPress={() => { Haptics.impact("light"); props.play(index()); }}
              class={`absolute inset-0 items-start justify-between p-3 active:opacity-75 disabled:opacity-40 ${focus}`}>
              <View class="flex-row items-center gap-1">
                <If when={playing()}>
                  <View class="h-[22px] px-2 rounded-full bg-primary flex-row items-center gap-1">
                    <Icon name="nowPlaying" class="size-2.5" color="primary-foreground" />
                    <Text class="font-semibold text-primary-foreground" style={{ fontSize: 10, lineHeight: 12 }}>播放中</Text>
                  </View>
                </If>
                <If when={!playing() && !!badge()}>
                  <View class="h-5 px-1.5 rounded-full items-center justify-center"
                    style={{
                      backgroundColor: "#14121266",
                      borderWidth: 1 / pixelRatio(),
                      borderColor: "#ffffff42",
                    }}>
                    <Text class="font-semibold text-cover-foreground" style={{ fontSize: 9.5, lineHeight: 11 }}>{badge()!.toUpperCase()}</Text>
                  </View>
                </If>
              </View>
              <View class="w-full gap-0.5 pr-9">
                <Text class="font-bold text-cover-foreground"
                  style={{ fontSize: 13.5, lineHeight: 17.5, numberOfLines: 2, textOverflow: "ellipsis" }}>
                  {track().title}
                </Text>
                <Text class="text-cover-foreground opacity-80"
                  style={{ fontSize: 11, lineHeight: 14, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {artistCredit(track().artists)}
                </Text>
              </View>
            </Button>
            <View class="absolute right-3 bottom-3 size-8 rounded-full items-center justify-center pointer-events-none"
              style={{
                backgroundColor: playing() ? token("primary") : "#14121275",
                borderWidth: 1 / pixelRatio(),
                borderColor: playing() ? "#ffffff4d" : "#ffffff66",
              }}>
              <Icon name={playing() ? "nowPlaying" : "play"}
                color={playing() ? "primary-foreground" : "cover-foreground"} class="size-3.5" />
            </View>
          </View>;
        }}
      </List>
    </View>
  </If>;
}
