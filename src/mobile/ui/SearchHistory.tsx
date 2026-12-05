import { signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { ConfirmDialog } from "./kit";

/** History chips trigger searches on the label and remove individual entries directly. */
export function SearchHistory(p: { words: string[]; submit: (s: string) => void; remove: (s: string) => void; clear: () => void }) {
  const confirming = signal(false);
  return <View class="px-(--mobile-page-inset) gap-2">
    <View class="flex-row justify-between items-center">
      <Text role="header" class="text-sm font-semibold text-foreground">搜索历史</Text>
      <Button accessibilityLabel="清空搜索历史" onPress={() => confirming.set(true)}
        class={`h-(--mobile-touch-target) -mr-1 px-1 flex-row items-center gap-1 active:opacity-60 ${focus}`}>
        <Icon name="trash" class="size-3.5" color="destructive" />
        <Text class="font-medium text-destructive" style={{ fontSize: token("mobile-body-size") }}>清空</Text>
      </Button>
    </View>
    <View class="flex-row flex-wrap gap-2"><Each of={p.words} key={w => w}>{word =>
      <View class="h-(--mobile-shortcut-height) max-w-(--mobile-history-chip-max) rounded-full bg-mobile-search-surface flex-row items-center pl-3 pr-1.5 gap-1">
        <Button class={`shrink min-w-0 h-full justify-center active:opacity-60 ${focus}`}
          hitSlop={{ top: 6, bottom: 6, left: 6 }} accessibilityLabel={"搜索" + word()}
          onPress={() => p.submit(word())}>
          <Text class="text-sm text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>{word()}</Text>
        </Button>
        <Button class={`size-5 shrink-0 rounded-full items-center justify-center active:opacity-60 ${focus}`}
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }} accessibilityLabel={"删除记录" + word()}
          onPress={() => p.remove(word())}>
          <Icon name="close" class="size-3" color="muted-foreground" />
        </Button>
      </View>
    }</Each></View>
    <ConfirmDialog open={confirming()} title="清空搜索历史？" note="所有搜索记录都会移除。" confirm="清空" close={() => confirming.set(false)} accept={() => { confirming.set(false); p.clear(); }} />
  </View>;
}
