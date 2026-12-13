// Opt-in live check of the 30 word limit and the rework against the real model.
// Skipped unless LIVE=1.
//   LIVE=1 LIVE_LOG=/tmp/live.log npx vitest run tests/server/word-limit.live.test.ts
// It reworks one row LIVE_REWORKS times (default the price row the way the design
// audit of quality loop 2 rejected it, old values 35, 49, 60; LIVE_KEY=segment_share
// takes the demo story's reject), drafts the sample once and writes the investor
// questions once. Each attempt and the word count of every stored text go to the
// console and, when LIVE_LOG is set, to that file (vitest hides the console of a
// passing test).
import { appendFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chat } from "@/lib/server/llm";
import { computeMarket } from "@/lib/server/market";
import { draft } from "@/lib/server/steps/draft";
import { questions } from "@/lib/server/steps/questions";
import { rework } from "@/lib/server/steps/rework";
import { WORDS_MAX, wordCount } from "@/lib/server/steps/shared";
import type { AttemptRecord, StepContext } from "@/lib/server/attempts";
import { SAMPLE } from "@/lib/types";
import { DEMO_COUNTS, demoAssumptions } from "./helpers";

const REWORKS = Number(process.env.LIVE_REWORKS ?? 4);
const KEY = process.env.LIVE_KEY === "segment_share" ? "segment_share" : "price_per_month";

function line(text: string) {
  console.log(text);
  if (process.env.LIVE_LOG) appendFileSync(process.env.LIVE_LOG, `${text}\n`);
}

function log(step: string, records: AttemptRecord[], texts: Record<string, string | null>) {
  for (const r of records) line(`${step} attempt ${r.attempt}: ok=${r.ok} ${r.ms} ms ${r.error ?? ""}`);
  for (const [name, t] of Object.entries(texts)) line(`  ${name} (${wordCount(t ?? "")} words): ${t}`);
}

// The real model, with each raw answer written to the log.
const logged: StepContext = {
  model: async (req) => {
    const reply = await chat(req);
    line(`    answer: ${reply.content.replace(/\s+/g, " ")}`);
    return reply;
  },
};

// The row as the founder rejected it, with the reason the founder gave.
function rejectedRow() {
  const [segment, price] = demoAssumptions();
  const at = "2026-12-13T12:00:00Z";
  if (KEY === "segment_share") {
    return {
      ...segment,
      status: "reworking" as const,
      rejections: [{ reason: "71.1 also counts engineering consultancies, architects are about 37 percent of it", at }],
    };
  }
  return {
    ...price,
    low: 35,
    base: 49,
    high: 60,
    status: "reworking" as const,
    rejections: [{ reason: "Small practices in France pay less than 60 EUR a month", at }],
  };
}

describe.skipIf(process.env.LIVE !== "1")("word limit live", () => {
  it(`reworks the ${KEY} row ${REWORKS} times with every text at most 30 words`, { timeout: 1_800_000 }, async () => {
    const results: Array<{ reworked: boolean; words: number[] }> = [];
    for (let i = 0; i < REWORKS; i++) {
      const out = await rework({ description: SAMPLE.description, counts: DEMO_COUNTS, row: rejectedRow() }, logged);
      log(`rework ${KEY} ${i + 1}`, out.records, {
        values: `low ${out.row.low}, base ${out.row.base}, high ${out.row.high}`,
        reason: out.row.reason,
        challenge: out.row.challenge,
      });
      results.push({ reworked: out.reworked, words: [wordCount(out.row.reason ?? ""), wordCount(out.row.challenge ?? "")] });
    }
    line(`rework ${KEY}: ${results.filter((r) => r.reworked).length} of ${REWORKS} reworked`);
    for (const r of results) {
      expect(r.reworked).toBe(true);
      for (const w of r.words) expect(w).toBeLessThanOrEqual(WORDS_MAX);
    }
  });

  it("drafts the sample with every text at most 30 words", { timeout: 900_000 }, async () => {
    const out = await draft({ description: SAMPLE.description, counts: DEMO_COUNTS, drill: false }, { model: chat });
    log("draft", out.records, Object.fromEntries(out.assumptions.flatMap((a) => [[`${a.key} reason`, a.reason], [`${a.key} challenge`, a.challenge]])));
    expect(out.origin).toBe("agent");
    for (const a of out.assumptions) {
      expect(wordCount(a.reason ?? "")).toBeLessThanOrEqual(WORDS_MAX);
      expect(wordCount(a.challenge ?? "")).toBeLessThanOrEqual(WORDS_MAX);
    }
  });

  it("writes the investor questions with every text at most 30 words", { timeout: 900_000 }, async () => {
    const assumptions = demoAssumptions("approved");
    const market = computeMarket(DEMO_COUNTS, assumptions)!;
    const out = await questions({ counts: DEMO_COUNTS, assumptions, market }, { model: chat });
    log("questions", out.records, Object.fromEntries(out.questions.flatMap((q, i) => [[`q${i + 1}`, q.question], [`why${i + 1}`, q.why]])));
    expect(out.missing).toBe(false);
    for (const q of out.questions) {
      expect(wordCount(q.question)).toBeLessThanOrEqual(WORDS_MAX);
      expect(wordCount(q.why)).toBeLessThanOrEqual(WORDS_MAX);
    }
  });
});
