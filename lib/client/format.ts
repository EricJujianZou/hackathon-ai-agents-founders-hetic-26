// Number formatting. The client never computes a market figure, a count or a
// sensitivity value; it only formats what the Run holds.
import type { AssumptionUnit } from "@/lib/types";

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** 95095 -> "95,095" */
export function formatCount(n: number): string {
  return whole.format(n);
}

/** 19570551 -> "19,570,551 EUR" */
export function formatEUR(n: number): string {
  return `${whole.format(n)} EUR`;
}

/** 19570551 -> "19.6M EUR", for the display numerals */
export function formatEURCompact(n: number): string {
  return `${compact.format(n)} EUR`;
}

/** 19570551 -> "19.6M", for ranges where the unit is said once */
export function formatCompact(n: number): string {
  return compact.format(n);
}

/** 35 percent -> "35%", 49 eur_per_month -> "49 EUR" */
export function formatAssumption(unit: AssumptionUnit, n: number): string {
  return unit === "percent" ? `${whole.format(n)}%` : `${whole.format(n)} EUR`;
}

/** 72 -> "72 s", 414 -> "6 min 54 s" */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 120) return `${s} s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest === 0 ? `${m} min` : `${m} min ${rest} s`;
}

/** Elapsed whole seconds from an ISO time, never below zero. */
export function elapsedSeconds(startedAt: string, now: number): number {
  const t = Date.parse(startedAt);
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((now - t) / 1000));
}
