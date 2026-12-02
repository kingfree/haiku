import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Button as Action, ConfirmDialog } from "./kit";

/** In management mode the same history chips remove individual persisted terms. */
export function SearchHistory(p: { words: string[]; submit: (s: string) => void; remove: (s: string) => void; clear: () => void }) {
  const editing = signal(false), confirming = signal(false);
  return <View class="px-(--mobile-page-inset) gap-2">
    <View class="flex-row justify-between items-center"><Text role="header" class="text-xl font-semibold text-foreground">搜索历史</Text>
      <Action title={editing() ? "完成" : "管理"} onPress={() => editing.set(!editing())} /></View>
    <View class="flex-row flex-wrap gap-2"><Each of={p.words} key={w => w}>{word => <Button class="h-(--mobile-shortcut-height) max-w-(--mobile-history-chip-max) rounded-full justify-center bg-mobile-chip-surface px-3 active:opacity-60"
      hitSlop={{ top: 6, bottom: 6 }} accessibilityLabel={(editing() ? "删除记录" : "搜索") + word()}
      onPress={() => editing() ? p.remove(word()) : p.submit(word())}><Text class="text-sm text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis" }}>{word() + (editing() ? " ×" : "")}</Text></Button>}</Each></View>
    <If when={editing()}><Action title="清空搜索历史" onPress={() => confirming.set(true)} /></If>
    <ConfirmDialog open={confirming()} title="清空搜索历史？" note="所有搜索记录都会移除。" confirm="清空" close={() => confirming.set(false)} accept={() => { confirming.set(false); p.clear(); }} />
  </View>;
}
