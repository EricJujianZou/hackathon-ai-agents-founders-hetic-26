// Prompt parts and row checks that the draft, rework and questions steps share.
import { z } from "zod";
import type { Assumption, AssumptionKey, Counts } from "@/lib/types";
import { SIZE_BANDS } from "@/lib/types";
import { ASSUMPTION_KEYS, ASSUMPTION_META, formatInt } from "../market";
import { inventedNumber } from "../attempts";

export const PERCENT_RULE = "Percents are written from 0 to 100, so 35 means 35 percent.";

export const NUMBER_RULE =
  "Write no number in a text field unless it appears in this message or is one of the values you chose. Never invent a statistic.";

export function bandLabel(code: string): string {
  return SIZE_BANDS.find((b) => b.code === code)?.label ?? code;
}

export function countsBlock(counts: Counts): string {
  const flag = (label: string | null) => (label ? ` (Eurostat flag: ${label})` : "");
  const lines = [
    `Country: ${counts.geoLabel}`,
    `Activity group: ${counts.group.display} ${counts.group.label}`,
    `Source: Eurostat dataset sbs_sc_ovw, enterprises, year ${counts.source.year}${
      counts.source.origin === "snapshot" ? `, from the bundled snapshot of ${counts.source.snapshotDate}` : ""
    }`,
    `Enterprises in the group, all sizes: ${formatInt(counts.total.value ?? 0)}${flag(counts.total.flagLabel)}`,
  ];
  for (const b of counts.bands) {
    lines.push(
      b.value === null
        ? `Enterprises with ${bandLabel(b.band)} persons employed: withheld by Eurostat${flag(b.flagLabel)}`
        : `Enterprises with ${bandLabel(b.band)} persons employed: ${formatInt(b.value)}${flag(b.flagLabel)}`,
    );
  }
  lines.push(`Enterprises in the chosen size bands: ${formatInt(counts.bandsSum)}`);
  if (counts.withheldBands.length) {
    lines.push(
      `Bands left out of SAM because Eurostat withholds them: ${counts.withheldBands.map(bandLabel).join(", ")}`,
    );
  }
  return lines.join("\n");
}

export const KEY_RULES: Record<AssumptionKey, string> = {
  segment_share:
    "segment_share: the percent of the enterprises in this activity group that fit the product and would use it. Above 0, at most 100.",
  price_per_month:
    "price_per_month: the price per firm per month in EUR. From 1 to 100000. If the description gives a price, use it as the base value.",
  capture_share:
    "capture_share: the percent of the SAM the product wins in 3 years. Above 0, at most 50.",
};

export function describeRow(a: Assumption): string {
  const unit = a.unit === "percent" ? "percent" : "EUR per month";
  const values =
    a.low === null ? "no values" : `low ${a.low}, base ${a.base}, high ${a.high} (${unit})`;
  return `${a.key} (${a.label}): ${values}${a.reason ? `. Reason: ${a.reason}` : ""}`;
}

// Text limits also go into the JSON schema as maxLength. Ollama turns the
// schema into a grammar, so a runaway string on the CPU model is closed at the
// limit instead of running into num_predict and leaving broken JSON (seen in
// the integrator's first demo run: draft attempt 2 stopped at 600 tokens inside
// a string). Groq's strict mode does not take maxLength; llm.ts strips it.
export const REASON_MAX = 240;
export const CHALLENGE_MAX = 240;

export const rowFields = {
  low: z.number(),
  base: z.number(),
  high: z.number(),
  reason: z.string().max(REASON_MAX),
  challenge: z.string().max(CHALLENGE_MAX),
};

export interface RowValues {
  low: number;
  base: number;
  high: number;
  reason: string;
  challenge: string;
}

// The draft and rework rules for one row. Returns a message or null.
export function checkRow(row: RowValues, key: AssumptionKey, allowed: Set<number>, path: string): string | null {
  if (row.low > row.base) return `${path}: low is above base`;
  if (row.base > row.high) return `${path}: base is above high`;
  if (key === "price_per_month") {
    if (row.low < 1 || row.high > 100_000) return `${path}: the price must be from 1 to 100000 EUR`;
  } else {
    const max = key === "capture_share" ? 50 : 100;
    if (row.low <= 0 || row.high > max) return `${path}: ${key} must be above 0 and at most ${max}`;
  }
  const reason = row.reason.trim();
  if (!reason) return `${path}.reason is empty`;
  if (reason.length > REASON_MAX) return `${path}.reason is longer than ${REASON_MAX} characters`;
  if (!row.challenge.trim().endsWith("?")) return `${path}.challenge must be a question ending with "?"`;
  const own = new Set([...allowed, row.low, row.base, row.high]);
  for (const field of ["reason", "challenge"] as const) {
    const n = inventedNumber(row[field], own);
    if (n !== null) return `${path}.${field} has the number ${n}, which is not in the input`;
  }
  return null;
}

export function agentRow(key: AssumptionKey, row: RowValues, revision: number, rejections: Assumption["rejections"]): Assumption {
  const meta = ASSUMPTION_META[key];
  return {
    key,
    label: meta.label,
    unit: meta.unit,
    low: row.low,
    base: row.base,
    high: row.high,
    reason: row.reason.trim(),
    challenge: row.challenge.trim(),
    status: "pending",
    origin: "agent",
    revision,
    rejections,
  };
}

export function emptyRows(): Assumption[] {
  return ASSUMPTION_KEYS.map((key) => ({
    key,
    label: ASSUMPTION_META[key].label,
    unit: ASSUMPTION_META[key].unit,
    low: null,
    base: null,
    high: null,
    reason: null,
    challenge: null,
    status: "pending",
    origin: "none",
    revision: 1,
    rejections: [],
  }));
}
