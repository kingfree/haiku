import { Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { artistCredit, type HomeTrack } from "../../state/home";
import { highlightRuns, stripHighlight } from "../../state/search";
import { focus } from "../../ui/Button";
import type { Accent } from "../../ui/theme";
import { Icon } from "../../ui/Icon";
import { ShelfCover } from "./ShelfCover";

const qualityNames: Record<string, string> = { standard: "标准", high: "高品质", lossless: "无损", hires: "Hi-Res" };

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
  const quality = () => props.track.quality?.[0];
  const hiRes = () => ["hires", "hi-res"].includes(quality()?.toLowerCase() ?? "");
  return <View class="h-(--mobile-track-height) flex-row items-center">
    <Button selected={props.playing} disabled={props.disabled} accessibilityLabel={`播放${props.keyword ? stripHighlight(props.track.title) : props.track.title}`} onPress={props.onPlay}
      class={`flex-1 min-w-0 h-full flex-row items-center gap-(--mobile-card-gap) active:opacity-60 ${focus}`}>
      <ShelfCover src={props.track.cover} class="size-(--mobile-track-cover-size) rounded-(--radius-inset)" />
      <View class="flex-1 min-w-0 gap-(--mobile-track-text-gap)">
        <Text class={props.playing ? "w-full font-medium text-primary" : "w-full font-medium text-foreground"}
          style={{ color: props.playing ? props.accent?.primary : undefined, fontSize: token("mobile-track-title-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>{resultText(props.track.title, props.keyword)}</Text>
        <View class="flex-row items-center gap-(--mobile-label-gap)">
          <If when={!!quality()}><View class="shrink-0 rounded-full bg-muted px-(--mobile-track-quality-px) py-(--mobile-track-quality-py)"
            style={{ backgroundColor: hiRes() ? (props.accent?.primary ?? token("primary")).slice(0, 7) + "26" : undefined }}>
            <Text class={hiRes() ? "font-semibold text-primary-soft-foreground" : "text-muted-foreground"}
              style={{ color: hiRes() ? props.accent?.onSoft : undefined, fontSize: token("mobile-track-quality-size"), numberOfLines: 1 }}>
              {qualityNames[quality()!] ?? quality()}
            </Text>
          </View></If>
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
