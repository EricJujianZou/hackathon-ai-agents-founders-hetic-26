// Builds the finished slide: the sources and the Markdown the founder copies.
// Every figure comes from the counts and the approved assumptions, computed in code.
import type { Assumption, Counts, InvestorQuestion, Market, RunStats, SlideResult } from "@/lib/types";
import { bandRangeLabel, formatEur, formatInt, formatPercent } from "./market";

export function slideSources(counts: Counts): SlideResult["sources"] {
  const s = counts.source;
  const snapshot = s.origin === "snapshot" ? ` (bundled snapshot of ${s.snapshotDate})` : "";
  return [
    {
      label: `Eurostat sbs_sc_ovw, ENT_NR, ${s.geo}, ${counts.group.display}, ${s.year}${snapshot}`,
      url: s.apiUrl,
    },
    { label: "Eurostat data browser: sbs_sc_ovw", url: s.browserUrl },
  ];
}

// "project tracking and timesheet software for small architecture firms" from the
// first sentence of the description, cut at a word near 100 characters.
export function productPhrase(description: string): string {
  const first = description.trim().split(/(?<=[.!?])\s/)[0].replace(/[.!?]+$/, "").trim();
  let phrase = first.length > 100 ? first.slice(0, 100).replace(/\s+\S*$/, "") : first;
  if (/^[A-Z][a-z]/.test(phrase)) phrase = phrase[0].toLowerCase() + phrase.slice(1);
  return phrase;
}

function value(a: Assumption, v: number | null): string {
  if (v === null) return "";
  return a.unit === "percent" ? formatPercent(v) : formatEur(v);
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ");

export function slideMarkdown(input: {
  description: string;
  counts: Counts;
  assumptions: Assumption[];
  market: Market;
  questions: InvestorQuestion[];
  questionsMissing: boolean;
  stats: Pick<RunStats, "provider" | "model" | "modelCalls" | "promptTokens" | "completionTokens">;
}): string {
  const { counts, market, assumptions } = input;
  const byKey = new Map(assumptions.map((a) => [a.key, a]));
  const seg = byKey.get("segment_share")!;
  const price = byKey.get("price_per_month")!;
  const cap = byKey.get("capture_share")!;
  const bands = bandRangeLabel(counts.bands.map((b) => b.band as Exclude<typeof b.band, "TOTAL">));
  const how = (firms: number) =>
    `${formatInt(firms)} firms x ${formatPercent(seg.base!)} x ${formatEur(price.base!)} x 12`;

  const lines: string[] = [];
  lines.push(`## Market size: ${cell(productPhrase(input.description))}, ${counts.geoLabel}`);
  lines.push("");
  lines.push("| | EUR per year | How |");
  lines.push("| - | - | - |");
  lines.push(`| TAM | ${formatInt(market.tam.base)} | ${how(counts.total.value ?? 0)} |`);
  lines.push(`| SAM | ${formatInt(market.sam.base)} | ${how(counts.bandsSum)} (${bands} employees) |`);
  lines.push(`| SOM | ${formatInt(market.som.base)} | ${formatInt(market.sam.base)} EUR x ${formatPercent(cap.base!)} |`);
  lines.push("");
  lines.push(
    `Range with every assumption at low and at high: TAM ${formatInt(market.tam.low)} to ${formatInt(market.tam.high)} EUR, ` +
      `SAM ${formatInt(market.sam.low)} to ${formatInt(market.sam.high)} EUR, SOM ${formatInt(market.som.low)} to ${formatInt(market.som.high)} EUR.`,
  );
  lines.push("");
  lines.push("| Assumption | Low | Base | High | Set by |");
  lines.push("| - | - | - | - | - |");
  for (const a of assumptions) {
    const by = a.origin === "agent" ? "agent, approved by the founder" : "founder";
    lines.push(`| ${a.label} | ${value(a, a.low)} | ${value(a, a.base)} | ${value(a, a.high)} | ${by} |`);
  }
  const widest = market.sensitivity.find((b) => b.widest);
  if (widest) {
    lines.push("");
    lines.push(
      `The assumption that moves SOM most: ${widest.label[0].toLowerCase()}${widest.label.slice(1)} (SOM ${formatInt(widest.somAtLow)} to ${formatInt(widest.somAtHigh)} EUR with the others at base).`,
    );
  }
  lines.push("");
  lines.push("### Questions an investor will ask");
  lines.push("");
  if (input.questionsMissing || input.questions.length === 0) {
    lines.push("The agent could not write the investor questions for this run.");
  } else {
    input.questions.forEach((q, i) => lines.push(`${i + 1}. ${cell(q.question)} ${cell(q.why)}`));
  }
  lines.push("");
  const withheld = counts.withheldBands.length
    ? ` Withheld by Eurostat and left out of SAM: ${bandRangeLabel(counts.withheldBands)} employees.`
    : "";
  lines.push(
    `Counts: Eurostat sbs_sc_ovw, enterprises, ${counts.group.display} ${counts.group.label}, ${counts.source.year}.${withheld} Assumptions approved by the founder.`,
  );
  lines.push("");
  lines.push("Sources:");
  for (const s of slideSources(counts)) lines.push(`- [${s.label}](${s.url})`);
  lines.push("");
  const tokens = input.stats.promptTokens + input.stats.completionTokens;
  lines.push(
    `Drafted with ${input.stats.model} (${input.stats.provider}), ${input.stats.modelCalls} model calls, ${formatInt(tokens)} tokens. The founder approved every assumption.`,
  );
  return lines.join("\n") + "\n";
}
