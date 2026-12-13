// TAM, SAM, SOM and the sensitivity bars, computed in code from the counts and the
// three assumptions. The model never writes a market figure.
//   TAM = total firms x segment share x price x 12
//   SAM = firms in the ticked bands x segment share x price x 12
//   SOM = SAM x capture share
// Percents are 0 to 100. Figures are rounded to whole euros only at the end.
import type {
  Assumption,
  AssumptionKey,
  Counts,
  Market,
  MarketFigure,
  SensitivityBar,
  SizeBand,
} from "@/lib/types";
import { SIZE_BANDS } from "@/lib/types";

export const ASSUMPTION_KEYS: AssumptionKey[] = ["segment_share", "price_per_month", "capture_share"];

export const ASSUMPTION_META: Record<
  AssumptionKey,
  { label: string; unit: "percent" | "eur_per_month"; short: string }
> = {
  segment_share: { label: "Share of these firms that fit", unit: "percent", short: "segment share" },
  price_per_month: { label: "Price per firm per month", unit: "eur_per_month", short: "price per month" },
  capture_share: { label: "Share of SAM won in 3 years", unit: "percent", short: "capture share" },
};

type Level = "low" | "base" | "high";
type Values = Record<AssumptionKey, number>;

const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function formatInt(n: number): string {
  return nf.format(Math.round(n));
}

export function formatPercent(n: number): string {
  return `${nf2.format(n)}%`;
}

export function formatEur(n: number): string {
  return `${nf2.format(n)} EUR`;
}

function tamOf(firms: number, v: Values): number {
  return (firms * v.segment_share * v.price_per_month * 12) / 100;
}

function somOf(firms: number, v: Values): number {
  return (firms * v.segment_share * v.price_per_month * 12 * v.capture_share) / 10_000;
}

function valuesAt(rows: Map<AssumptionKey, Assumption>, level: Level): Values {
  const out = {} as Values;
  for (const k of ASSUMPTION_KEYS) out[k] = rows.get(k)![level] as number;
  return out;
}

// "10 to 49" for 10-19 and 20-49; runs that are not next to each other are listed.
export function bandRangeLabel(bands: SizeBand[]): string {
  const bounds: Record<SizeBand, [number, number | null]> = {
    "0_1": [0, 1],
    "2-9": [2, 9],
    "10-19": [10, 19],
    "20-49": [20, 49],
    "50-249": [50, 249],
    GE250: [250, null],
  };
  const order = SIZE_BANDS.map((b) => b.code);
  const sorted = order.filter((b) => bands.includes(b));
  const runs: Array<[number, number | null]> = [];
  let prevIdx = -2;
  for (const b of sorted) {
    const idx = order.indexOf(b);
    const [lo, hi] = bounds[b];
    if (idx === prevIdx + 1 && runs.length) runs[runs.length - 1][1] = hi;
    else runs.push([lo, hi]);
    prevIdx = idx;
  }
  return runs.map(([lo, hi]) => (hi === null ? `${lo} or more` : `${lo} to ${hi}`)).join(", ");
}

export function computeMarket(counts: Counts | null, assumptions: Assumption[]): Market | null {
  if (!counts || counts.total.value === null) return null;
  const rows = new Map(assumptions.map((a) => [a.key, a]));
  const complete = ASSUMPTION_KEYS.every((k) => {
    const a = rows.get(k);
    return a && a.low !== null && a.base !== null && a.high !== null;
  });
  if (!complete) return null;

  const total = counts.total.value;
  const inBands = counts.bandsSum;
  const at = { low: valuesAt(rows, "low"), base: valuesAt(rows, "base"), high: valuesAt(rows, "high") };
  const figure = (f: (v: Values) => number): MarketFigure => ({
    low: Math.round(f(at.low)),
    base: Math.round(f(at.base)),
    high: Math.round(f(at.high)),
  });

  const tam = figure((v) => tamOf(total, v));
  const sam = figure((v) => tamOf(inBands, v));
  const som = figure((v) => somOf(inBands, v));

  const b = at.base;
  const formula = {
    tam: `${formatInt(total)} firms x ${formatPercent(b.segment_share)} x ${formatEur(b.price_per_month)} x 12 = ${formatInt(tam.base)} EUR`,
    sam: `${formatInt(inBands)} firms x ${formatPercent(b.segment_share)} x ${formatEur(b.price_per_month)} x 12 = ${formatInt(sam.base)} EUR`,
    som: `${formatInt(sam.base)} EUR x ${formatPercent(b.capture_share)} = ${formatInt(som.base)} EUR`,
  };

  const bars: SensitivityBar[] = ASSUMPTION_KEYS.map((key) => {
    const a = rows.get(key)!;
    const somAtLow = Math.round(somOf(inBands, { ...b, [key]: a.low as number }));
    const somAtHigh = Math.round(somOf(inBands, { ...b, [key]: a.high as number }));
    return { key, label: a.label, somAtLow, somAtHigh, swing: somAtHigh - somAtLow, widest: false };
  });
  bars.sort((x, y) => y.swing - x.swing);
  if (bars.length) bars[0].widest = true;

  return {
    currency: "EUR",
    tam,
    sam,
    som,
    formula,
    sensitivity: bars,
    allApproved: ASSUMPTION_KEYS.every((k) => rows.get(k)?.status === "approved"),
  };
}
