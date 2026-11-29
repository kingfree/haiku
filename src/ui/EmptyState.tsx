import { Text, View } from "nsh";
import { Button } from "./Button";
/** Text-only empty state, nudged slightly above center so it reads as optically centered. */
export function EmptyState(props: { title: string; description: string; action?: { label: string; onPress: () => void } }) {
  return <View class="flex-1 items-center justify-center pl-(--content-inset-left) pr-(--content-inset-right) pt-6 pb-16">
    <View class="max-w-80 items-center gap-2">
      <Text role="header" class="text-lg font-semibold text-foreground text-center">{props.title}</Text>
      <Text class="text-center text-sm leading-relaxed text-muted-foreground">{props.description}</Text>
    </View>
    {props.action && <Button class="mt-5 px-4" label={props.action.label} onPress={props.action.onPress} />}
  </View>;
}
