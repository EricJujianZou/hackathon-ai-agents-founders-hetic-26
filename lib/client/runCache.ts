// Hands the Run from POST /api/runs to the run page, so /runs/[id] renders the
// classifying state at once instead of waiting for its first GET.
import type { Run } from "@/lib/types";

const primed = new Map<string, Run>();

export function primeRun(run: Run): void {
  primed.set(run.id, run);
}

export function peekRun(id: string): Run | null {
  return primed.get(id) ?? null;
}

export function forgetRun(id: string): void {
  primed.delete(id);
}
