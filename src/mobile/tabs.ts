import type { SettingsDestination } from "./pages/settings/context";
import { PluginService } from "haiku/native";
import type { HomeEntry } from "../state/home";

/** An item can still open a preview when its source supplies no detail reference. */
export type MobileCard = { title: string; cover?: string; reference?: HomeEntry["to"]["reference"] };

/** The source reference is encoded by the host and stays intact on the navigation stack. */
export type MobileRoute = SettingsDestination | { kind: "root" } | { kind: "me" } | { kind: "local"; id: string; title: string } | { kind: "category"; source: string; id: string; title: string } | { kind: "search"; destination?: string } | { kind: "detail"; title: string; cover?: string }
  | { kind: "source"; reference: string; title: string; cover?: string };

/** Maps supported music entities to their paginated detail page. */
export function detailRoute(card: MobileCard): MobileRoute {
  const ref = card.reference;
  if (ref?.kind === "category") return { kind: "category", source: ref.source, id: ref.id, title: card.title };
  if (ref && ["playlist", "album", "toplist", "program", "artist"].includes(ref.kind)) {
    return { kind: "source", reference: PluginService.reference(ref.source, ref.kind, ref.id), title: card.title, cover: card.cover };
  }
  return { kind: "detail", title: card.title, cover: card.cover };
}
