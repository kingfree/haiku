import { safeArea, Text, token, View, type AnimatedValue, type InputRef, type JSX } from "nsh";
import { Button } from "nsh/base";
import { ScrollBackplate, TextField } from "./kit";
import { BackButton } from "./kit/NavBar";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";

/** Includes the status bar and any result tabs below the search controls. */
export function searchBarHeight(extraHeight = 0) {
  return safeArea().top + token("mobile-discover-bar-height") + extraHeight;
}

/** Pins the controls above a native scroll-linked glass backplate. */
export function SearchTopBar(props: { scroll: AnimatedValue; children: JSX.Element; tabs?: JSX.Element; extraHeight?: number; back?: () => void }) {
  return <View class="absolute inset-x-0 top-0 justify-end" style={{ height: searchBarHeight(props.extraHeight), pointerEvents: "box-none" }}>
    <ScrollBackplate scroll={props.scroll} height={searchBarHeight(props.extraHeight)} />
    <View style={{ pointerEvents: "box-none" }} class="flex-row items-center h-(--mobile-search-height) mb-(--mobile-discover-bar-bottom) gap-(--mobile-discover-bar-gap) px-(--mobile-page-inset)">
      <If when={!!props.back}><BackButton onPress={props.back!} /></If>
      {props.children}
    </View>
    {props.tabs}
  </View>;
}

const shape = "flex-1 min-w-0 h-(--mobile-search-height) flex-row items-center px-(--mobile-search-inset) gap-(--mobile-search-gap) rounded-full bg-mobile-search-surface";
const label = "搜索歌曲、歌手、歌单";

type SearchFieldProps = { onOpen: () => void; trailing?: JSX.Element } | {
  value: string; placeholder?: string; onChange: (value: string) => void; onSubmit: (value: string) => void; inputRef: (node: InputRef) => void;
};

/** The discovery shortcut and editable search field share geometry, icon and material. */
export function SearchField(props: SearchFieldProps) {
  const icon = <Icon name="search" class="size-(--mobile-search-icon-size)" color="muted-foreground" />;
  if ("onOpen" in props) return <View class={shape}><Button class={`flex-1 min-w-0 h-full flex-row items-center gap-(--mobile-search-gap) active:opacity-60 ${focus}`}
    hitSlop={(token("mobile-touch-target") - token("mobile-search-height")) / 2} accessibilityLabel={label} onPress={props.onOpen}>
    {icon}<Text class="text-muted-foreground" style={{ fontSize: token("mobile-search-text-size"), numberOfLines: 1, textOverflow: "ellipsis", flexShrink: 1 }}>{label}…</Text>
  </Button>{props.trailing}</View>;
  let input: InputRef;
  return <View class={shape}>
    {icon}
    <TextField search title={props.placeholder ?? label} value={props.value} placeholder={props.placeholder ?? label} change={props.onChange} submit={props.onSubmit}
      inputRef={node => { input = node; props.inputRef(node); }} />
    <If when={!!props.value}><Button accessibilityLabel={props.placeholder ? "清除筛选" : "清除搜索词"} class={`size-(--mobile-search-icon-size) rounded-full bg-muted-foreground items-center justify-center active:opacity-60 ${focus}`}
      hitSlop={(token("mobile-touch-target") - token("mobile-search-icon-size")) / 2} onPress={() => { props.onChange(""); input.focus(); }}>
      <Icon name="close" class="size-(--mobile-shelf-caption-size)" tint={token("mobile-search-surface")} />
    </Button></If>
  </View>;
}
