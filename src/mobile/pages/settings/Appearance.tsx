import { token, View } from "nsh";
import { Button as Pressable } from "nsh/base";
import { Icon } from "../../../ui/Icon";
import { brands, type AppearanceMode } from "../../../ui/theme";
import { Segmented, Group, Row, SelectRow } from "../../ui/kit";
import type { PageProps } from "./context";

/** Mobile appearance preferences use the same live theme as desktop. */
export function Appearance(p: PageProps) {
  const a = p.appearance;
  return <><Group title="外观模式"><Segmented value={a.mode()} items={[
    { value: "light", title: "浅色" }, { value: "dark", title: "深色" }, { value: "system", title: "跟随系统" },
  ]} choose={v => void a.setMode(v as AppearanceMode)} /></Group>
    <Group title="主题色"><View role="radiogroup" accessibilityLabel="主题色" class="flex-row flex-wrap p-4 gap-y-4">
      <Each of={brands} key={brand => brand[0]}>{brand => {
        const color = () => token(`brand-${brand()[0]}`), selected = () => a.brand() === brand()[0];
        return <Pressable role="radio" selected={selected()} accessibilityLabel={brand()[1]} class="w-1/4 h-[46px] items-center justify-center active:opacity-60"
          onPress={() => void a.setBrand(brand()[0])}>
          <View class="size-[46px] rounded-full items-center justify-center" style={{ borderWidth: 2, borderColor: selected() ? color() : token("mobile-group-surface") }}>
            <View class="size-9 items-center justify-center rounded-full" style={{ backgroundColor: color() }}>
              <If when={selected()}><Icon name="check" small tint={token("mobile-kit-thumb")} /></If></View></View></Pressable>;
      }}</Each></View></Group><Group title="主题"><SelectRow first title="主题" value="haiku" items={[{ value: "haiku", title: "Haiku" }]} choose={() => {}} /></Group>
    <Group title="装饰" note={a.error()}><Row first title="歌单字符云" checked={a.detailSky()} toggle={v => void a.setDetailSky(v)} /></Group></>;
}
