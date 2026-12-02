import { signal, effect } from "nsh";
import { BackupService, type Core } from "haiku/native";
interface Preview {
  meta: {
    schemaVersion: number; appName: string; appVersion: string; createdAt: string;
    platform: string; includesToken: boolean; includes: string[];
  };
  legacyPlugins: string[];
}
interface RestoreResult {
  safetyBackup: string;
  legacyPlugins: string[];
  warnings: string[];
}

/** Retains the inspected snapshot through confirmation; restore uses the original bytes. */
export function backupSettings(props: { core: Core; fixturePath?: string; initialDialog?: "export" | "import" }) {
  const exporting = signal(props.initialDialog === "export");
  const includeToken = signal(false), busy = signal(false), error = signal("");
  const selected = signal(""), preview = signal<Preview | null>(null);
  const result = signal<RestoreResult | null>(null), exported = signal("");
  async function run(action: () => Promise<void>) {
    busy.set(true); error.set("");
    try { await action(); } catch (e) { error.set(String(e)); } finally { busy.set(false); }
  }
  async function inspect() {
    const path = props.fixturePath ?? await BackupService.pickImport();
    if (!path) return;
    const next = await props.core.backup.inspect(path) as Preview;
    selected.set(path); preview.set(next); result.set(null);
  }
  effect(() => {
    if (props.initialDialog === "import") void run(inspect);
  });
  const included = () => {
    const paths = preview()?.meta.includes ?? [];
    return [
      ["设置", "haiku_state/settings.json", "app"], ["喜欢", "haiku_state/likes.json", "library"],
      ["歌单与喜欢", "haiku_state/playlists.loro", "library"], ["来源", "haiku_state/sources.json", "app"],
      ["插件包", "plugin_packages/", "app"], ["插件实例及登录凭据", "plugin_sources/", "app"],
      ["GitHub PAT", "secrets.json", "app"],
    ].filter(([, path]) => paths.some(entry => entry.startsWith(path)));
  };
  const contents = (group?: "app" | "library") => included()
    .filter(([, , category]) => !group || category === group).map(([name]) => name).join(group ? "、" : " · ");
  async function save(path: string) {
    await props.core.backup.export(path, { includeGithubToken: includeToken() });
    exported.set(path); exporting.set(false);
  }
  async function restore() {
    result.set(await props.core.backup.import(selected()) as RestoreResult);
    preview.set(null);
  }
  return { exporting, includeToken, busy, error, selected, preview, result, exported, run, inspect, contents, save, restore };
}
