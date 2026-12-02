import { Image, Text, token, View, type JSX } from "nsh";
import type { PlaylistDetailPalette } from "./detailPalette";
import { ShelfCover } from "./ShelfCover";

/** Artwork dissolves into the cover-derived reading surface beneath the title and actions. */
export function DetailHero(p: { title: string; origin: string; logo?: string; count: string; description?: string; cover?: string; art?: JSX.Element; tint: string; palette?: PlaylistDetailPalette; children: JSX.Element }) {
  function gradient() {
    const palette = p.palette;
    const clear = token("transparent");
    if (palette) {
      // The title stays on the reading surface even when the description makes the header taller.
      return `linear-gradient(to bottom, ${palette.shade} 0%, ${clear} ${token("mobile-playlist-cover-clear-stop")}px, ${palette.reading} ${token("mobile-playlist-cover-reading-stop")}px, ${palette.background} 100%)`;
    }
    return `linear-gradient(to bottom, ${token("cover-shade")} 0%, ${clear} 26%, ${p.tint} 72%, ${token("background")} 100%)`;
  }
  return <View class="relative">
    <View class="absolute inset-0 overflow-hidden"><If when={!!p.art} else={<ShelfCover src={p.cover} class="absolute inset-0" />}>{p.art}</If>
      <View class="absolute inset-0" style={{ backgroundImage: gradient() }} /></View>
    <View class="px-(--mobile-page-inset) gap-2 pb-4" style={{ paddingTop: token("mobile-cover-hero") }}>
      <View class="flex-row items-center gap-1.5"><If when={!!p.logo}><Image src={p.logo!} class="size-4 rounded" /></If><Text class="text-xs text-muted-foreground" style={{ color: p.palette?.muted }}>{p.origin}</Text></View>
      <If when={!!p.palette} else={
        <View class="flex-row items-baseline gap-2">
          <Text role="header" class="shrink min-w-0 font-bold text-foreground" style={{ fontSize: token("mobile-detail-title"), numberOfLines: 2, textOverflow: "ellipsis" }}>{p.title}</Text>
          <View class="shrink-0 px-2 py-0.5 rounded-full bg-muted"><Text class="text-xs font-medium text-muted-foreground">{p.count}</Text></View>
        </View>
      }>
        <Text role="header" accessibilityLabel={`${p.title}，${p.count}`} class="font-bold text-(--mobile-playlist-detail-title)" style={{ color: p.palette!.foreground }}>
          {p.title.trimEnd() + "\u2060"}<View class="align-middle pl-(--mobile-playlist-count-gap)">
            <View class="h-5.5 px-2 rounded-full justify-center" style={{ backgroundColor: p.palette!.chip }}>
              <Text class="text-xs font-semibold" style={{ color: p.palette!.chipInk }}>{p.count}</Text>
            </View>
          </View>
        </Text>
      </If>
      <If when={!!p.description}><Text class="text-sm text-muted-foreground" style={{ color: p.palette?.muted }}>{p.description}</Text></If>
      <View class="mt-2 flex-row items-center gap-2">{p.children}</View>
    </View></View>;
}
