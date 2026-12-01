import type { Core } from "haiku/native";
import type { createSettings } from "../../../state/settings";
import type { PluginsState } from "../../../state/plugins";
import type { backupSettings } from "../../../state/backupSettings";
import type { createAppearance } from "../../../ui/theme";

export type SettingsPage = "appearance" | "playback" | "lyrics" | "provider" | "download" | "template" | "storage" | "sync" | "preview"
  | "plugins" | "plugin" | "login" | "web" | "diagnostics" | "logs" | "about" | "license" | "notices";
export type SettingsDestination = { kind: "setting"; page: SettingsPage; title: string; id?: string; source?: string; method?: string };
export interface SettingsContext {
  core: Core; settings: ReturnType<typeof createSettings>; plugins: PluginsState;
  appearance: ReturnType<typeof createAppearance>; backup: ReturnType<typeof backupSettings>;
  webUrl: import("nsh").Signal<string>; bottom: number; open: (page: SettingsPage, title: string, id?: string, source?: string, method?: string) => void; back: () => void;
}
export interface PageProps extends SettingsContext { route: SettingsDestination }
