import { Image, List, Text, token, View, type AnimatedValue } from "nsh";
import { Core } from "haiku/native";
import appIcon from "../../../../assets/icon/ios.png";
import { aboutInfo, noticeText } from "../../../state/diagnostics";
import { Group, Row, settingsContentPadding } from "../../ui/kit";
import type { PageProps } from "./context";

const documents = [
  ["", "完整声明", ""], ["rust", "Rust 依赖", "包名、版本与许可标识"],
  ["iconoir", "Iconoir", "图标许可"], ["undraw", "unDraw", "插画许可"],
] as const;

/** Offline index into the application's bundled licenses. */
export function About(p: PageProps) {
  const { version } = aboutInfo();
  return <><View class="mx-2 mt-2 flex-row items-center gap-3.5"><Image src={appIcon} class="size-(--mobile-identity-size) rounded-(--radius-surface)" />
    <View class="gap-1"><Text class="text-xl font-semibold text-foreground">Haiku</Text>
      <Text class="text-xs text-muted-foreground">版本 {version}</Text></View></View>
    <Group title="应用"><Row first title="许可证" onPress={() => p.open("license", "许可证")} /></Group>
    <Group title="第三方声明"><Each of={documents}>{(doc, i) => <Row first={!i()} title={doc()[1]} note={doc()[2]}
      onPress={() => p.open("notices", doc()[0] ? doc()[1] : "第三方声明", doc()[0])} />}</Each></Group></>;
}

/** Long inventories scroll by paragraph, keeping only visible text views mounted. */
export function Reader(p: PageProps & { scroll: AnimatedValue }) {
  const text = p.route.page === "license" ? Core.licenseText() : noticeText(p.route.id);
  const paragraphs = text.trimEnd().split(/\n\s*\n/);
  return <List class="flex-1" scrollValue={p.scroll} each={paragraphs} keyExtractor={(_, i) => String(i)}
    contentStyle={settingsContentPadding(p.bottom)}
    estimatedItemSize={token("mobile-row-height")}>{value => <View selectable class="pb-4"><Text class="text-sm leading-6 text-foreground">{value()}</Text></View>}</List>;
}
