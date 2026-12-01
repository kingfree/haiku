import { Image, Text, View } from "nsh";
import { Core } from "haiku/native";
import appIcon from "../../../../assets/icon/ios.png";
import { aboutInfo } from "../../../state/diagnostics";
import { Group, Row } from "../../ui/kit";
import type { PageProps } from "./context";

/** Bundled identification and legal documents are available offline. */
export function About(p: PageProps) {
  const info = aboutInfo();
  if (p.route.page !== "about") return <View selectable><Text class="text-sm text-foreground">{p.route.page === "license" ? Core.licenseText() : info.notices}</Text></View>;
  return <><View class="items-center gap-2"><Image src={appIcon} class="size-[72px] rounded-(--radius-surface)" />
    <Text class="text-xl font-semibold text-foreground">Haiku</Text><Text class="text-sm text-muted-foreground">{info.version}</Text></View>
    <Group><Row first title="许可证" onPress={() => p.open("license","许可证")} />
      <Row title="第三方声明" onPress={() => p.open("notices","第三方声明")} /></Group></>;
}
