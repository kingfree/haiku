import { computed, List, token, View } from "nsh";
import type { HomeTrack } from "../../state/home";
import { trackKey } from "../../state/playback";
import { TrackRow } from "./TrackRow";

const rowsPerColumn = 3;
/** Each snap advances one three-song card, leaving the next card in view. */
export function DiscoverTracks(props: {
  tracks: HomeTrack[]; width: number; playingKey: string; busy: boolean; play: (index: number) => void;
}) {
  const starts = computed(() => Array.from({ length: Math.ceil(props.tracks.length / rowsPerColumn) },
    (_, index) => index * rowsPerColumn));
  const width = () => props.width - token("mobile-page-inset") - token("mobile-track-peek-inset");
  const stride = () => width() + token("mobile-card-gap");
  return <View style={{ height: rowsPerColumn * token("mobile-track-height") + 2 * token("mobile-track-card-pad") }}>
    <If when={width() > 0}>
      <List horizontal scrollbar={false} class="flex-1" each={starts()} keyExtractor={String}
        estimatedItemSize={width()} snapToInterval={stride()} disableIntervalMomentum
        contentStyle={{ gap: token("mobile-card-gap"), paddingLeft: token("mobile-page-inset"), paddingRight: token("mobile-track-peek-inset") }}>
        {start => <View class="shrink-0 rounded-(--mobile-track-card-radius) bg-mobile-group-surface py-(--mobile-track-card-pad)" style={{ width: width() }}>
          <Each of={props.tracks.slice(start(), start() + rowsPerColumn)}>{(track, index) => {
            const key = computed(() => trackKey(track()));
            return <View class="px-(--mobile-track-card-inset)"><TrackRow track={track()} playing={props.playingKey === key()} disabled={props.busy} trailing="play"
              onPlay={() => props.play(start() + index())} /></View>;
          }}</Each>
        </View>}
      </List>
    </If>
  </View>;
}
