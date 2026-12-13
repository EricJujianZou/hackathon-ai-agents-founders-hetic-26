// Umami events from ARCH.md ## Analytics. Data never includes the description text.
type EventData = Record<string, string | number | boolean | string[]>;

declare global {
  interface Window {
    umami?: { track: (name: string, data?: EventData) => void };
  }
}

export type EventName =
  | "start_run"
  | "pick_activity"
  | "nace_search"
  | "source_click"
  | "step_log_open"
  | "assumption_approve"
  | "assumption_edit"
  | "assumption_reject"
  | "finalize"
  | "copy_markdown"
  | "repo_click";

export function track(name: EventName, data?: EventData): void {
  if (typeof window === "undefined") return;
  try {
    window.umami?.track(name, data);
  } catch {
    // Analytics never breaks the product.
  }
}
