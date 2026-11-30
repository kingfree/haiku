import { signal } from "nsh";
import { ToastManager, type ToastEntry } from "nsh/base";

export type ToastTone = "info" | "success" | "warning" | "error" | "loading";
export interface ToastAction { label: string; onPress: () => void }
export interface ToastInput {
  /** Showing a toast with the id of a mounted one replaces it in place (loading → result). */
  id?: string;
  tone?: ToastTone;
  title: string;
  description?: string;
  action?: ToastAction;
  /** Milliseconds; null keeps it until dismissed. Defaults by tone. */
  timeout?: number | null;
}
/** What the native manager holds: JSON only, so callbacks stay in `actions`. */
export interface ToastData extends Required<Pick<ToastInput, "id" | "title">> {
  tone: ToastTone; description?: string; actionLabel?: string;
}

/** Visible at once; older ones wait in the manager. */
export const TOAST_LIMIT = 3;
const TICK = 100;
const defaultTimeout: Record<ToastTone, number | null> = {
  info: 4000, success: 4000, warning: 8000, error: 8000, loading: null,
};

let manager: ToastManager | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let next = 0;
// Functions do not survive the trip through the native ToastManager.
const actions = new Map<string, () => void>();
const entries = signal<ToastEntry[]>([]);
const paused = signal(false);

function sync() {
  entries.set(manager ? manager.visible(TOAST_LIMIT) : []);
}
/** The manager's clock only moves when advanced; tick only while something is mounted. */
function schedule() {
  if (timer !== undefined || !manager || manager.isEmpty()) return;
  timer = setTimeout(() => {
    timer = undefined;
    if (!manager) return;
    const advance = manager.advance(paused());
    for (const removed of advance.removed) actions.delete(removed.id);
    if (advance.changed) sync();
    schedule();
  }, TICK);
}

/** App-wide toast queue. Rust owns no part of it: it is screen state. */
export const toast = {
  show(input: ToastInput): string {
    manager ??= new ToastManager();
    const tone = input.tone ?? "info";
    const id = input.id ?? `toast-${++next}`;
    const value: ToastData = { id, tone, title: input.title, description: input.description, actionLabel: input.action?.label };
    if (input.action) actions.set(id, input.action.onPress); else actions.delete(id);
    manager.push(id, value, { timeout: input.timeout !== undefined ? input.timeout : defaultTimeout[tone] });
    sync();
    schedule();
    return id;
  },
  dismiss(id: string) {
    if (manager?.dismiss(id)) { sync(); schedule(); }
  },
  /** Shows a loading toast, then replaces it with the outcome. Rejections are rethrown. */
  async promise<T>(work: Promise<T>, text: {
    loading: string;
    success: (value: T) => ToastInput | string;
    error: (error: unknown) => ToastInput | string;
  }, id?: string): Promise<T> {
    const key = toast.show({ id, tone: "loading", title: text.loading });
    const settle = (input: ToastInput | string, tone: ToastTone) =>
      toast.show(typeof input === "string" ? { id: key, tone, title: input } : { tone, ...input, id: key });
    try {
      const value = await work;
      settle(text.success(value), "success");
      return value;
    } catch (error) {
      settle(text.error(error), "error");
      throw error;
    }
  },
};

/** The rendering side: entries to draw and the stack's hover/press pause. */
export const toastView = {
  entries: () => entries(),
  setPaused(value: boolean) { paused.set(value); },
  /** Runs a toast's action and dismisses it. */
  act(id: string) {
    const run = actions.get(id);
    toast.dismiss(id);
    run?.();
  },
};

/** Rejections from native methods arrive as strings or Errors carrying "CODE: message". */
export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^[A-Z_]+:\s*/, "") || "操作失败";
}
