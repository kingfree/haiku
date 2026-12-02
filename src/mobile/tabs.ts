import type { SettingsDestination } from "./pages/settings/context";
import { PluginService } from "haiku/native";
import type { HomeEntry } from "../state/home";
import { createNavStack } from "nsh/base";
import type { IconName } from "../ui/Icon";

/** An item can still open a preview when its source supplies no detail reference. */
export type MobileCard = { title: string; cover?: string; reference?: HomeEntry["to"]["reference"] };

/** The source reference is encoded by the host and stays intact on the navigation stack. */
export type MobileRoute = SettingsDestination | { kind: "root" } | { kind: "search" } | { kind: "detail"; title: string; cover?: string }
  | { kind: "source"; reference: string; title: string; cover?: string };

/** Maps supported music entities to their paginated detail page. */
export function detailRoute(card: MobileCard): MobileRoute {
  const ref = card.reference;
  if (ref && ["playlist", "album", "toplist", "program", "artist"].includes(ref.kind)) {
    return { kind: "source", reference: PluginService.reference(ref.source, ref.kind, ref.id), title: card.title, cover: card.cover };
  }
  return { kind: "detail", title: card.title, cover: card.cover };
}

function tab(title: string, icon: IconName) {
  return {
    item: { title, icon },
    stack: createNavStack<MobileRoute>([{ kind: "root" }]),
  };
}

/** Each destination owns its stack across tab switches. */
export const tabs = [
  tab("发现", "home"),
  tab("歌单", "playlist"),
  tab("音乐库", "music"),
  tab("我的", "user"),
];
