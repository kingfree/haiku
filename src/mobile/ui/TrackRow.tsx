import { Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { artistCredit, type HomeTrack } from "../../state/home";
import { highlightRuns, stripHighlight } from "../../state/search";
import { focus } from "../../ui/Button";
import type { Accent } from "../../ui/theme";
import { Icon } from "../../ui/Icon";
import { ShelfCover } from "./ShelfCover";

const qualityNames: Record<string, string> = {
  master: "母带", jymaster: "母带", atmos: "全景声", dolby: "杜比", spatial: "全景声",
  hires: "Hi-Res", "hi-res": "Hi-Res", lossless: "无损", sq: "无损", flac: "无损",
  high: "高品质", hq: "高品质", standard: "标准",
};

const qualityPalette = [
  ["mobile-quality-master-bg", "mobile-quality-master-fg"],
  ["mobile-quality-hires-bg", "mobile-quality-hires-fg"],
  ["mobile-quality-lossless-bg", "mobile-quality-lossless-fg"],
  ["mobile-quality-high-bg", "mobile-quality-high-fg"],
  ["mobile-quality-standard-bg", "mobile-quality-standard-fg"],
  ["mobile-quality-other-bg", "mobile-quality-other-fg"],
] as const;

type QualityTone = typeof qualityPalette[number];

const qualityTones: Record<string, QualityTone> = {
  master: qualityPalette[0], jymaster: qualityPalette[0], atmos: qualityPalette[0],
  dolby: qualityPalette[0], spatial: qualityPalette[0], 母带: qualityPalette[0], 全景声: qualityPalette[0], 杜比: qualityPalette[0],
  hires: qualityPalette[1], "hi-res": qualityPalette[1], hr: qualityPalette[1],
  lossless: qualityPalette[2], sq: qualityPalette[2], flac: qualityPalette[2], 无损: qualityPalette[2],
  high: qualityPalette[3], hq: qualityPalette[3], 高品质: qualityPalette[3], 极高: qualityPalette[3],
  standard: qualityPalette[4], 标准: qualityPalette[4],
};

function qualityBadge(raw: string): { label: string; bg: QualityTone[0]; fg: QualityTone[1] } {
  const key = raw.trim().toLowerCase();
  let tone = qualityTones[key];
  if (!tone) {
    let hash = 0;
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    tone = qualityPalette[hash % qualityPalette.length];
  }
  return { label: qualityNames[key] ?? raw, bg: tone[0], fg: tone[1] };
}

/** Compact semantic pill displaying a track's audio quality tier. */
export function QualityBadge(props: { quality?: string | null }) {
  const badge = () => props.quality ? qualityBadge(props.quality) : undefined;
  return <If when={!!badge()}><View class="shrink-0 rounded-full px-(--mobile-track-quality-px) py-(--mobile-track-quality-py)"
    style={{ backgroundColor: token(badge()!.bg) }}>
    <Text class="font-semibold"
      style={{ color: token(badge()!.fg), fontSize: token("mobile-track-quality-size"), numberOfLines: 1 }}>
      {badge()!.label}
    </Text>
  </View></If>;
}

/** Renders source emphasis, or literal keyword matches from plain-text sources, inside one paragraph. */
export function resultText(value: string, keyword?: string, highlight?: string) {
  if (!keyword) return value;
  return highlightRuns(value, keyword).map(run => run.match
    ? <Text style={{ color: highlight ?? token("primary") }}>{run.text}</Text> : run.text);
}

/** Shared song row. Playback controls can be supplied alongside the row. */
export function TrackRow(props: {
  track: HomeTrack; accent?: Accent; keyword?: string; playing: boolean; disabled?: boolean; trailing?: "play" | "playing"; onPlay: () => void;
}) {
  return <View class="h-(--mobile-track-height) flex-row items-center">
    <Button selected={props.playing} disabled={props.disabled} accessibilityLabel={`播放${props.keyword ? stripHighlight(props.track.title) : props.track.title}`} onPress={props.onPlay}
      class={`flex-1 min-w-0 h-full flex-row items-center gap-(--mobile-card-gap) active:opacity-60 ${focus}`}>
      <ShelfCover src={props.track.cover} class="size-(--mobile-track-cover-size) rounded-(--radius-inset)" />
      <View class="flex-1 min-w-0 gap-(--mobile-track-text-gap)">
        <Text class={props.playing ? "w-full font-medium text-primary" : "w-full font-medium text-foreground"}
          style={{ color: props.playing ? props.accent?.primary : undefined, fontSize: token("mobile-track-title-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>{resultText(props.track.title, props.keyword)}</Text>
        <View class="flex-row items-center gap-(--mobile-label-gap)">
          <QualityBadge quality={props.track.quality?.[0]} />
          <Text class="flex-1 min-w-0 text-muted-foreground"
            style={{ fontSize: token("mobile-shelf-caption-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>
            {resultText(artistCredit(props.track.artists), props.keyword)}
          </Text>
        </View>
      </View>
      <If when={!!props.trailing}><View class="w-(--mobile-touch-target) items-center justify-center">
        {props.trailing === "playing"
          ? <Icon name="nowPlaying" class="size-(--mobile-track-play-icon-size)" color="primary" tint={props.accent?.primary} />
          : <Icon name="play" class="size-(--mobile-track-play-icon-size)" color="muted-foreground" />}
      </View></If>
    </Button>
  </View>;
}

/** Keeps loading rows aligned with the two lines of song metadata. */
export function TrackRowSkeleton() {
  return <View class="h-(--mobile-track-height) flex-row items-center gap-(--mobile-card-gap)">
    <View class="size-(--mobile-track-cover-size) rounded-(--radius-inset) bg-muted" />
    <View class="flex-1 gap-(--mobile-track-text-gap)">
      <View class="w-2/3 h-(--mobile-track-title-size) rounded-full bg-muted" />
      <View class="w-1/3 h-(--mobile-shelf-caption-size) rounded-full bg-muted" />
    </View>
    <View class="w-(--mobile-touch-target)" />
  </View>;
}
