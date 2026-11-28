import { Image, platform, Text, View } from "nsh";
import { Radio, RadioGroup } from "nsh/base";
import type { createSettings } from "../state/settings";
import { focus } from "./Button";
import { Icon } from "./Icon";
import { SettingSection } from "./SettingsControls";
import vinyl from "../../assets/app-icons/vinyl-thumb@2x.png";
import headphones from "../../assets/app-icons/headphones-thumb@2x.png";
import moon from "../../assets/app-icons/moon-thumb@2x.png";
import cassette from "../../assets/app-icons/cassette-thumb@2x.png";

/** The icons the Dock can show; ids match `appIcon` in settings and the native artwork. */
export const appIcons = [
  { id: "vinyl", label: "黑胶", image: vinyl },
  { id: "headphones", label: "耳机", image: headphones },
  { id: "moon", label: "月夜", image: moon },
  { id: "cassette", label: "磁带", image: cassette },
] as const;

/** Whether this platform can change the app icon while it runs (macOS: the Dock icon). */
export const appIconSwitching = platform.os === "macos";

export function AppIconOptions(props: { settings: ReturnType<typeof createSettings> }) {
  const current = () => props.settings.value()?.appIcon ?? "vinyl";
  return (
    <SettingSection title="应用图标" description="程序坞中的图标会立即更换；应用未运行时，访达与启动台仍显示默认的黑胶图标。">
      <RadioGroup class="flex-row flex-wrap gap-3 px-3 py-2">
        {appIcons.map((icon) => {
          const selected = () => current() === icon.id;
          return (
            <Radio
              accessibilityLabel={`应用图标：${icon.label}`}
              testID={`app-icon-${icon.id}`}
              checked={selected()}
              onChange={() => void props.settings.update({ appIcon: icon.id })}
              class={`w-20 items-center gap-1.5 rounded-(--radius-panel) border-2 p-1.5 active:opacity-80 ${focus} ${selected() ? "border-ring bg-selection" : "border-transparent"}`}
            >
              <View class="relative size-16">
                <Image src={icon.image} class="size-16" style={{ objectFit: "contain" }} />
                <If when={selected()}>
                  <View class="absolute -right-1 -bottom-1 size-5 items-center justify-center rounded-full bg-primary">
                    <Icon name="check" small color="primary-foreground" />
                  </View>
                </If>
              </View>
              <Text class={`text-xs ${selected() ? "text-selection-foreground font-medium" : "text-muted-foreground"}`}>{icon.label}</Text>
            </Radio>
          );
        })}
      </RadioGroup>
    </SettingSection>
  );
}
