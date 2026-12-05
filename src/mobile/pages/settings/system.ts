import { platform } from "nsh";
import { Share } from "nsh-extra";
import { Core, BackupService, PluginService } from "haiku/native";
import type { PageProps } from "./context";

/** Mobile share targets receive an app-owned archive; desktop previews use the save panel. */
export async function exportBackup(p: PageProps) {
  const mobile = platform.os === "ios" || platform.os === "android";
  const path = mobile ? await Core.sharePath("backup") : await BackupService.pickExport();
  if (!path) return "";
  await p.backup.save(path);
  if (!mobile) return "备份已导出";
  const result = await Share.show({ title: "Haiku 备份", files: [path] });
  return result.action === "shared" ? "备份已分享" : "";
}

/** Export the installed package through the same host serializer as the desktop menu. */
export async function exportPlugin(p: PageProps, id: string) {
  const mobile = platform.os === "ios" || platform.os === "android";
  const path = mobile ? await Core.sharePath("plugin") : await PluginService.pickExport(id);
  if (!path) return;
  await p.core.plugins.exportPackage(id, path);
  if (mobile) await Share.show({ title: "Haiku 插件", files: [path] });
}
