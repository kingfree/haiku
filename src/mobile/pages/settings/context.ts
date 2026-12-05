import type { Core } from "haiku/native";
import type { createSettings } from "../../../state/settings";
import type { PluginsState } from "../../../state/plugins";
import type { backupSettings } from "../../../state/backupSettings";
import type { createAppearance } from "../../../ui/theme";

/** Destinations in the mobile settings stack. */
export type SettingsPage = "appearance" | "playback" | "lyrics" | "provider" | "download" | "template" | "storage" | "scrape" | "sync" | "account" | "bind" | "export" | "preview"
  | "plugins" | "plugin" | "login" | "web" | "diagnostics" | "logs" | "about" | "license" | "notices";
/** Persistable route identity, excluding editable drafts and credentials. */
export type SettingsDestination = { kind: "setting"; page: SettingsPage; title: string; id?: string; source?: string; method?: string };
/** Shell-owned state and navigation shared by the settings pages. */
export interface SettingsContext {
  core: Core; settings: ReturnType<typeof createSettings>; plugins: PluginsState;
  appearance: ReturnType<typeof createAppearance>; backup: ReturnType<typeof backupSettings>;
  webUrl: import("nsh").Signal<string>; bottom: number; open: (page: SettingsPage, title: string, id?: string, source?: string, method?: string) => void; back: () => void;
}
/** A settings destination with access to its shell. */
export interface PageProps extends SettingsContext { route: SettingsDestination }
