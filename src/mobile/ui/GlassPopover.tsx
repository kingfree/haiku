import { token, View, type JSX } from "nsh";
import { Popover } from "nsh/base";
import { glassSurface } from "./glassSurface";

/** Only the fitted menu surface draws glass while the anchored overlay fades in or out. */
export function GlassPopover(p: {
  open: boolean; onOpenChange: (open: boolean) => void; offset?: number; trigger: JSX.Element; children: JSX.Element;
}) {
  return <Popover open={p.open} onOpenChange={e => p.onOpenChange(e.open)} align="end"
    offset={p.offset ?? 6} margin={token("mobile-page-inset")}
    popupClass="transition-opacity duration-150 ease-out motion-reduce:transition-none"
    popupStartingClass="opacity-0" popupEndingClass="opacity-0" trigger={p.trigger}>
    <View class="rounded-(--mobile-group-radius) p-(--mobile-label-gap)" style={glassSurface()}>{p.children}</View>
  </Popover>;
}
