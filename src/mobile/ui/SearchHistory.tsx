import { computed, fontScale, signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { ConfirmSheet, Sheet, Button as KitButton } from "./kit";
import { focus } from "../../ui/Button";
import { Icon } from "../../ui/Icon";

const chip = `h-(--mobile-shortcut-height) max-w-(--mobile-history-chip-max) px-(--mobile-shortcut-inset) flex-row items-center justify-center rounded-full bg-muted active:opacity-60 ${focus}`;

/** Count the chips that actually fit, reserving the end of the last row for expansion only on overflow. */
function collapsedCount(widths: number[], width: number, gap: number, expandWidth: number) {
  let row = 1, used = 0, lastWithExpand = 0;
  for (const [i, size] of widths.entries()) {
    if (used && used + gap + size > width) { row++; used = 0; }
    used += (used ? gap : 0) + size;
    if (row > 3) return lastWithExpand;
    if (row < 3 || used + gap + expandWidth <= width) lastWithExpand = i + 1;
  }
  return widths.length;
}

/** Search history wraps at the measured chip widths, including at larger system font sizes. */
export function SearchHistory(props: {
  words: string[]; submit: (word: string) => void; remove: (word: string) => void; clear: () => void;
}) {
  const expanded = signal(false), width = signal(0);
  const sizes = signal(new Map<string, number>());
  const sizeKey = (word: string) => JSON.stringify([fontScale(), word]);
  const count = computed(() => {
    if (expanded() || !width()) return props.words.length;
    const measured = props.words.map(word => sizes().get(sizeKey(word)) ?? 0);
    if (measured.includes(0)) return props.words.length;
    return collapsedCount(measured, width(), token("mobile-shortcut-gap"), token("mobile-history-expand-width"));
  });
  function recordWidth(word: string, size: number) {
    const key = sizeKey(word);
    if (size > 0 && sizes().get(key) !== size) sizes.set(new Map(sizes()).set(key, size));
  }
  const confirming = signal(false), selected = signal<string | null>(null);
  return <View class="pt-(--mobile-card-gap) px-(--mobile-page-inset) gap-(--mobile-card-gap)">
    <View class="flex-row items-center justify-between">
      <Text role="header" class="font-semibold text-foreground" style={{ fontSize: token("mobile-history-title-size") }}>搜索历史</Text>
      <Button accessibilityLabel="清空搜索历史" class={`size-(--mobile-history-delete-size) items-center justify-center rounded-full active:opacity-60 ${focus}`}
        hitSlop={(token("mobile-touch-target") - token("mobile-history-delete-size")) / 2} onPress={() => confirming.set(true)}>
        <Icon name="trash" color="muted-foreground" class="size-(--mobile-track-play-icon-size)" />
      </Button>
    </View>
    <View class="flex-row flex-wrap items-start gap-(--mobile-shortcut-gap) overflow-hidden" onLayout={e => width.set(e.bounds.size.width)}
      style={{ maxHeight: expanded() ? undefined : 3 * token("mobile-shortcut-height") + 2 * token("mobile-shortcut-gap") }}>
      <Each of={props.words.slice(0, count())} key={sizeKey}>{word =>
        <View class="shrink-0" onLayout={e => recordWidth(word(), e.bounds.size.width)}>
          <View role="button" focusable accessibilityLabel={word()} class={chip} hitSlop={{ top: 7, bottom: 7 }}
            accessibilityActions={[{ name: "remove", label: "删除这条记录" }]} onAccessibilityAction={() => selected.set(word())}
            onPress={() => props.submit(word())} onLongPress={() => selected.set(word())} onContextMenu={() => selected.set(word())}>
            <Text class="min-w-0 shrink text-foreground" style={{ fontSize: token("mobile-body-size"), numberOfLines: 1, textOverflow: "ellipsis" }}>{word()}</Text>
          </View>
        </View>}
      </Each>
      <If when={count() < props.words.length}><Button class={`${chip} w-(--mobile-history-expand-width)`} accessibilityLabel="展开搜索历史" onPress={() => expanded.set(true)}>
        <Text class="text-foreground" style={{ fontSize: token("mobile-body-size") }}>展开</Text>
        <Icon name="down" class="size-(--mobile-header-icon-size)" color="muted-foreground" />
      </Button></If>
    </View>
    <ConfirmSheet open={confirming()} title="清空搜索历史？" note="所有搜索记录都会移除。" confirm="清空" close={() => confirming.set(false)}
      accept={() => { confirming.set(false); props.clear(); }} />
    <Sheet open={selected() !== null} title={selected() ?? ""} close={() => selected.set(null)}>
      <KitButton title="删除这条记录" variant="destructiveText" onPress={() => { const word = selected()!; selected.set(null); props.remove(word); }} />
    </Sheet>
  </View>;
}
