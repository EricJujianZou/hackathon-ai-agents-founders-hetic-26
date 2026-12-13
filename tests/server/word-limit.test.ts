// Model text is at most 30 words, because DESIGN.md sets 30 words per reason and the
// design audit of quality loop 2 failed a reworked price reason of 34 words
// ("Changed low from 35 to 40 and high from 60 to -55 ..."). That text also showed
// "-55" where the stored high was 55.
import { describe, expect, it } from "vitest";
import type { AttemptRecord, StepContext } from "@/lib/server/attempts";
import { computeMarket } from "@/lib/server/market";
import { shortlist } from "@/lib/server/nace";
import { classify, classifyMessages } from "@/lib/server/steps/classify";
import { draft, draftMessages } from "@/lib/server/steps/draft";
import { questions, questionsMessages } from "@/lib/server/steps/questions";
import { rework, reworkMessages } from "@/lib/server/steps/rework";
import { plainText } from "@/lib/server/steps/shared";
import { SAMPLE } from "@/lib/types";
import { DEMO_COUNTS, VALID_DRAFT, VALID_REWORK, demoAssumptions, validQuestions } from "./helpers";

const words = (s: string | null) => (s ?? "").trim().split(/\s+/).filter(Boolean).length;

// The reworked reason the design auditor measured on the Review page.
const AUDIT_REASON =
  "Changed low from 35 to 40 and high from 60 to –55 to align with market pricing observed in France, ensuring base remains at 49 and values reflect realistic, observed pricing in the sector.";

// A model that gives the answers in order (the last one repeats).
function scripted(...answers: string[]) {
  const records: AttemptRecord[] = [];
  let calls = 0;
  const ctx: StepContext = {
    model: async () => {
      const content = answers[Math.min(calls, answers.length - 1)];
      calls += 1;
      return { content, promptTokens: 1, completionTokens: 1, ms: 1, provider: "ollama", model: "test-model" };
    },
    onRecord: (r) => records.push(r),
    sleep: async () => {},
  };
  return { ctx, records };
}

// The price row as it stood in the audit run before the founder rejected it.
const rejectedPrice = () => ({
  ...demoAssumptions()[1],
  low: 35,
  base: 49,
  high: 60,
  status: "reworking" as const,
  rejections: [{ reason: "Small practices in France pay less than 60 EUR a month", at: "2026-12-13T12:00:00Z" }],
});

describe("30 word limit on model text", () => {
  it("fails the 34-word reworked reason of the design audit and keeps the retry", async () => {
    expect(words(AUDIT_REASON)).toBe(34);
    const long = { low: 40, base: 49, high: 55, reason: AUDIT_REASON, challenge: "Will small practices pay 49 EUR a month?" };
    const short = { ...long, reason: "Small French practices pay less, so the high price comes down." };
    const m = scripted(JSON.stringify(long), JSON.stringify(short));
    const out = await rework({ description: SAMPLE.description, counts: DEMO_COUNTS, row: rejectedPrice() }, m.ctx);
    expect(m.records[0].error).toBe("check: price_per_month.reason has 34 words; write one sentence of at most 30 words");
    expect(out.reworked).toBe(true);
    expect(out.row.reason).toBe("Small French practices pay less, so the high price comes down.");
  });

  it("keeps the leading whole sentences of a reason that fit in 30 words", async () => {
    const d = structuredClone(VALID_DRAFT);
    d.assumptions[0].reason =
      "The product is for architecture firms, and group 71.1 also holds engineering consultancies. " +
      "Engineering consultancies rarely bill by fee stage, so only a part of the group would buy a tool built around stages.";
    const m = scripted(JSON.stringify(d));
    const out = await draft({ description: SAMPLE.description, counts: DEMO_COUNTS, drill: false }, m.ctx);
    expect(m.records[0].error).toBeNull();
    expect(out.assumptions[0].reason).toBe("The product is for architecture firms, and group 71.1 also holds engineering consultancies.");
  });

  it("fails a challenge over 30 words", async () => {
    const d = structuredClone(VALID_DRAFT);
    d.assumptions[1].challenge =
      "Before you approve this price, have you asked a few small architecture practices in France whether they would pay the same monthly price for a tool that only tracks hours against fee stages?";
    const m = scripted(JSON.stringify(d), JSON.stringify(VALID_DRAFT));
    await draft({ description: SAMPLE.description, counts: DEMO_COUNTS, drill: false }, m.ctx);
    expect(m.records[0].error).toBe("check: assumptions.1.challenge has 33 words; write a question of at most 30 words");
  });

  it("fails an investor question over 30 words and trims a long why line to its first sentence", async () => {
    const assumptions = demoAssumptions("approved");
    const market = computeMarket(DEMO_COUNTS, assumptions)!;
    const widest = market.sensitivity.find((b) => b.widest)!.key;
    const longQuestion = validQuestions(widest);
    longQuestion.questions[0].question =
      "If you have no sales team and only reach architecture practices through your own network, which channel will bring you the first paying firms, and how much will each signed firm cost you?";
    const longWhy = validQuestions(widest);
    longWhy.questions[1].why =
      "Eurostat gives size bands only for the whole group. " +
      "This assumption relies on a founder's judgment about the proportion of architects within the group, but the data does not separate them.";
    const m = scripted(JSON.stringify(longQuestion), JSON.stringify(longWhy));
    const out = await questions({ counts: DEMO_COUNTS, assumptions, market }, m.ctx);
    expect(m.records[0].error).toBe("check: questions.0.question has 33 words; write a question of at most 30 words");
    expect(m.records[1].error).toBeNull();
    expect(out.questions[1].why).toBe("Eurostat gives size bands only for the whole group.");
  });

  it("trims a classify reason over 30 words to its first sentence", async () => {
    const list = shortlist(SAMPLE.description);
    const reason =
      "Architecture firms are in this group and bill by stage. Most of them now log their hours in a sheet by hand, and this is the job that the tool does for them.";
    const picks = list.slice(0, 3).map((g) => ({ code: g.code, reason }));
    const m = scripted(JSON.stringify({ picks }));
    const out = await classify({ description: SAMPLE.description, shortlist: list }, m.ctx);
    expect(out.origin).toBe("agent");
    for (const c of out.candidates) expect(c.reason).toBe("Architecture firms are in this group and bill by stage.");
  });

  it("every prompt asks for at most 25 words", () => {
    const assumptions = demoAssumptions("approved");
    const market = computeMarket(DEMO_COUNTS, assumptions)!;
    const prompts = [
      classifyMessages(SAMPLE.description, shortlist(SAMPLE.description)),
      draftMessages(SAMPLE.description, DEMO_COUNTS),
      reworkMessages(SAMPLE.description, DEMO_COUNTS, rejectedPrice()),
      questionsMessages(DEMO_COUNTS, assumptions, market),
    ].map((ms) => ms.map((x) => x.content).join("\n"));
    for (const p of prompts) {
      expect(p).toContain("at most 25 words");
      expect(p).not.toMatch(/at most \d+ characters/);
    }
  });

  it("asks the rework for a reason, not a list of changed values", () => {
    const text = reworkMessages(SAMPLE.description, DEMO_COUNTS, rejectedPrice())[1].content;
    expect(text).not.toContain("says what you changed");
    expect(text).toContain("Do not list the old or new values");
  });
});

describe("dash before a number", () => {
  it("drops a dash the model put before a number, since no value here is negative", () => {
    expect(plainText("High goes from 60 to –55 because small firms pay less.")).toBe("High goes from 60 to 55 because small firms pay less.");
    expect(plainText("High goes from 60 to -55.")).toBe("High goes from 60 to 55.");
    expect(plainText("A drop of −5 points (-2 at low).")).toBe("A drop of 5 points (2 at low).");
  });

  it("keeps hyphens inside words and number ranges", () => {
    expect(plainText("A 10-person firm and a 20-49 band.")).toBe("A 10-person firm and a 20-49 band.");
    expect(plainText("Firms with 10–19 employees.")).toBe("Firms with 10 to 19 employees.");
  });

  it("stores a reworked reason with the value the row holds", async () => {
    const answer = { ...VALID_REWORK, low: 40, base: 49, high: 55, reason: "High goes from 60 to –55 because small French firms pay less." };
    const m = scripted(JSON.stringify(answer));
    const out = await rework({ description: SAMPLE.description, counts: DEMO_COUNTS, row: rejectedPrice() }, m.ctx);
    expect(out.reworked).toBe(true);
    expect(out.row.reason).toBe("High goes from 60 to 55 because small French firms pay less.");
  });
});
