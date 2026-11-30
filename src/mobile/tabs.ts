import { createNavStack } from "nsh/base";
import type { IconName } from "../ui/Icon";

/** A collection preview stays on the discovery stack until the user goes back. */
export type MobileRoute = { kind: "root" } | { kind: "detail"; title: string; cover?: string };

function tab(title: string, icon: IconName) {
  return {
    item: { title, icon },
    stack: createNavStack<MobileRoute>([{ kind: "root" }]),
  };
}

/** Each destination owns its stack across tab switches. */
export const tabs = [
  tab("发现", "home"),
  tab("搜索", "search"),
  tab("音乐库", "music"),
  tab("我的", "user"),
];
