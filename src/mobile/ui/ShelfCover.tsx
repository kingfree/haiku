import { Image, token, View, type ViewStyle } from "nsh";
import { Icon, type IconName } from "../../ui/Icon";

/**
 * Lifts artwork off the page: a flat cover on a flat background reads as pasted on. The caller puts this on a
 * frame that does not clip, because a cover clips its own corners.
 */
export function coverElevation(): ViewStyle {
  return { boxShadow: [{ x: 0, y: 5, blur: 16, color: token("mobile-cover-shadow") }] };
}

/** Fills the sized cover frame and supplies a placeholder for missing artwork. */
export function ShelfCover(props: { src?: string | null; class: string; fallback?: IconName; placeholder?: { background: string; ink: string } }) {
  return <View class={`relative shrink-0 overflow-hidden items-center justify-center bg-muted ${props.class}`}
    style={{ backgroundColor: props.placeholder?.background }}>
    <If when={!!props.src}><Image src={props.src!} class="absolute inset-0" style={{ objectFit: "cover" }} /></If>
    <If when={!props.src}><Icon name={props.fallback ?? "music"} color="muted-foreground" tint={props.placeholder?.ink} /></If>
  </View>;
}
