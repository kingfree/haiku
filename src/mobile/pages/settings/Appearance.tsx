import { Canvas, computed, Text, token, View, type CanvasRenderingContext2D, type CanvasSize } from "nsh";
import { Button as Pressable } from "nsh/base";
import { Icon } from "../../../ui/Icon";
import { brands, brandTheme, type AppearanceMode } from "../../../ui/theme";
import { Group, Row, SelectRow } from "../../ui/kit";
import type { PageProps } from "./context";

const modes = [["light", "浅色"], ["dark", "深色"], ["system", "跟随系统"]] as const;

function sample(cx: CanvasRenderingContext2D, size: CanvasSize, colors: Record<string, string>) {
  const { width, height } = size;
  cx.fillStyle = colors.background;
  cx.fillRect(0, 0, width, height);
  for (const [radius, color] of [[16, colors.foreground], [8, colors.primary]] as const) {
    cx.beginPath();
    cx.arc(width / 2, 26, radius, 0, Math.PI * 2);
    cx.fillStyle = color;
    cx.fill();
  }
  for (let i = 0; i < 3; i++) {
    cx.fillStyle = i === 0 ? colors["muted-foreground"] : colors.border;
    cx.fillRect(width * 0.12, 52 + i * 7, width * (i === 0 ? 0.5 : 0.76), 3);
  }
  cx.fillStyle = colors.primary;
  cx.fillRect(width * 0.28, 79, width * 0.44, 3);
}

/** Each sample previews the selected brand in its own appearance. */
export function Appearance(p: PageProps) {
  const a = p.appearance, palette = computed(() => brandTheme(a.brand()).cssVars);
  function draw(cx: CanvasRenderingContext2D, size: CanvasSize, mode: AppearanceMode) {
    sample(cx, size, palette()[mode === "dark" ? "dark" : "light"]);
    if (mode === "system") {
      cx.save();
      cx.beginPath();
      cx.moveTo(size.width, 0);
      cx.lineTo(size.width, size.height);
      cx.lineTo(0, size.height);
      cx.closePath();
      cx.clip();
      sample(cx, size, palette().dark);
      cx.restore();
    }
  }
  return <><Group bare title="外观模式"><View role="radiogroup" class="flex-row gap-2">
    <Each of={modes}>{mode => <Pressable role="radio" accessibilityLabel={mode()[1]} selected={mode()[0] === a.mode()}
      class="flex-1 min-w-0 gap-1.5 active:opacity-60" onPress={() => void a.setMode(mode()[0])}>
      <View class={`h-(--mobile-mode-height) p-1 rounded-xl border-2 bg-mobile-group-surface ${a.mode() === mode()[0] ? "border-primary" : "border-border"}`}>
        <Canvas class="flex-1 rounded-md" draw={(cx, size) => draw(cx, size, mode()[0])} /></View>
      <Text class="text-xs text-center text-muted-foreground">{mode()[1] + (a.mode() === mode()[0] ? " ✓" : "")}</Text>
    </Pressable>}</Each></View></Group>
    <Group title="主题色"><View role="radiogroup" accessibilityLabel="主题色" class="flex-row flex-wrap px-4 py-5 gap-y-3.5">
      <Each of={brands} key={brand => brand[0]}>{brand => {
        const color = () => token(`brand-${brand()[0]}`), selected = () => a.brand() === brand()[0];
        return <Pressable role="radio" selected={selected()} accessibilityLabel={brand()[1]} class="w-1/4 items-center gap-1 active:opacity-60"
          onPress={() => void a.setBrand(brand()[0])}>
          <View class="size-11 border-2 rounded-full items-center justify-center" style={{ borderColor: selected() ? color() : token("transparent") }}>
            <View class="size-9 items-center justify-center rounded-full" style={{ backgroundColor: color() }}>
              <If when={selected()}><Icon name="check" small tint={token("mobile-kit-thumb")} /></If></View></View>
          <Text class="text-xs text-muted-foreground">{brand()[1]}</Text></Pressable>;
      }}</Each></View></Group>
    <Group title="主题与装饰" note={a.error()}><SelectRow first title="主题" value="haiku" items={[{ value: "haiku", title: "Haiku" }]} choose={() => {}} />
      <Row title="歌单字符云" checked={a.detailSky()} toggle={v => void a.setDetailSky(v)} /></Group></>;
}
