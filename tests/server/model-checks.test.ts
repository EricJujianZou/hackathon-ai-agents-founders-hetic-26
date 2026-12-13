// The checks every model step runs on an answer, the 3-attempt rule, the fallback of
// each step after 3 failures, and the drill. The model is a test double; no network.
import { describe, expect, it } from "vitest";
import { type AttemptRecord, type StepContext, numbersIn, validate } from "@/lib/server/attempts";
import { ModelError, type ModelRequest } from "@/lib/server/llm";
import { computeMarket } from "@/lib/server/market";
import { shortlist } from "@/lib/server/nace";
import { KEYWORD_REASON, classify } from "@/lib/server/steps/classify";
import { draft } from "@/lib/server/steps/draft";
import { questions } from "@/lib/server/steps/questions";
import { rework } from "@/lib/server/steps/rework";
import { SAMPLE } from "@/lib/types";
import { z } from "zod";
import { DEMO_COUNTS, VALID_DRAFT, VALID_REWORK, demoAssumptions, validQuestions } from "./helpers";

type Answer = string | Error | ((req: ModelRequest) => string);

// A model that gives the answers in order (the last one repeats) and keeps every request.
function scripted(...answers: Answer[]) {
  const requests: ModelRequest[] = [];
  const records: AttemptRecord[] = [];
  const ctx: StepContext = {
    model: async (req) => {
      requests.push(req);
      const a = answers[Math.min(requests.length - 1, answers.length - 1)];
      if (a instanceof Error) throw a;
      const content = typeof a === "function" ? a(req) : a;
      return { content, promptTokens: 100, completionTokens: 40, ms: 5, provider: "ollama", model: "test-model" };
    },
    onRecord: (r) => records.push(r),
    sleep: async () => {},
  };
  return { ctx, requests, records };
}

const draftWith = (change: (d: typeof VALID_DRAFT) => void) => {
  const d = structuredClone(VALID_DRAFT);
  change(d);
  return JSON.stringify(d);
};

const draftInput = { description: SAMPLE.description, counts: DEMO_COUNTS, drill: false };

function parses(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

describe("validate", () => {
  const schema = z.strictObject({ n: z.number() });
  it("passes a valid answer, also inside a code fence", () => {
    expect(validate('{"n": 3}', schema, () => null)).toEqual({ value: { n: 3 } });
    expect(validate('```json\n{"n": 3}\n```', schema, () => null)).toEqual({ value: { n: 3 } });
  });
  it("names bad JSON, a wrong type, an extra key and a failed check", () => {
    expect(validate('{"n": 3', schema, () => null)).toMatchObject({ error: expect.stringMatching(/^schema: /) });
    expect(validate('{"n": "3"}', schema, () => null)).toEqual({ error: "schema: n: expected number" });
    expect(validate('{"n": 3, "m": 1}', schema, () => null)).toEqual({ error: "schema: unexpected key m" });
    expect(validate('{"n": 3}', schema, () => "n is odd")).toEqual({ error: "check: n is odd" });
  });
});

describe("numbersIn", () => {
  it("reads thousands separators, decimals and NACE codes", () => {
    expect(numbersIn("95,095 firms in 71.1, 1,5 percent, 1.234.567 EUR")).toEqual([95095, 71.1, 1.5, 1234567]);
  });
});

describe("draft step", () => {
  it("accepts a valid answer on attempt 1 at temperature 0.2", async () => {
    const m = scripted(JSON.stringify(VALID_DRAFT));
    const out = await draft(draftInput, m.ctx);
    expect(out.origin).toBe("agent");
    expect(out.assumptions.map((a) => [a.key, a.low, a.base, a.high, a.status, a.revision])).toEqual([
      ["segment_share", 25, 35, 45, "pending", 1],
      ["price_per_month", 39, 49, 69, "pending", 1],
      ["capture_share", 2, 5, 10, "pending", 1],
    ]);
    expect(m.requests).toHaveLength(1);
    expect(m.requests[0].temperature).toBe(0.2);
    expect(m.requests[0].schemaName).toBe("assumptions");
    expect(m.records).toEqual([expect.objectContaining({ step: "draft", attempt: 1, ok: true, error: null, drill: false })]);
  });

  const failures: Array<[string, string, RegExp]> = [
    ["a missing key", draftWith((d) => d.assumptions.pop()), /^schema: assumptions: /],
    ["a missing field", draftWith((d) => delete (d.assumptions[0] as Partial<(typeof d.assumptions)[0]>).reason), /^schema: assumptions\.0\.reason: expected string$/],
    ["low above base", draftWith((d) => (d.assumptions[0].low = 40)), /^check: assumptions\.0: low is above base \(low 40, base 35\); give segment_share with low <= base <= high$/],
    ["base above high", draftWith((d) => (d.assumptions[1].high = 45)), /^check: assumptions\.1: base is above high \(base 49, high 45\); give price_per_month with low <= base <= high$/],
    ["a percent of 120", draftWith((d) => (d.assumptions[0].high = 120)), /^check: assumptions\.0: segment_share must be above 0 and at most 100$/],
    ["a capture share above 50", draftWith((d) => (d.assumptions[2].high = 60)), /^check: assumptions\.2: capture_share must be above 0 and at most 50$/],
    ["a key given twice", draftWith((d) => (d.assumptions[2].key = "segment_share")), /^check: assumptions\.2\.key segment_share appears twice$/],
    [
      "an invented number in a reason",
      draftWith((d) => (d.assumptions[0].reason = "About 37 percent of these firms are architects.")),
      /^check: assumptions\.0\.reason has the number 37, which is not in the input$/,
    ],
    ["a challenge that is not a question", draftWith((d) => (d.assumptions[1].challenge = "Check the price.")), /^check: assumptions\.1\.challenge must be a question/],
    ["a cut answer", JSON.stringify(VALID_DRAFT).slice(0, 200), /^schema: /],
  ];

  for (const [name, answer, message] of failures) {
    it(`fails ${name}, then passes on the retry with the error in the messages`, async () => {
      const m = scripted(answer, JSON.stringify(VALID_DRAFT));
      const out = await draft(draftInput, m.ctx);
      expect(m.records[0].ok).toBe(false);
      expect(m.records[0].error).toMatch(message);
      expect(m.records[1]).toMatchObject({ attempt: 2, ok: true });
      expect(m.requests[1].temperature).toBe(0.5);
      const last = m.requests[1].messages.at(-1)!;
      expect(last.role).toBe("user");
      expect(last.content).toContain(`Your answer failed this check: ${m.records[0].error}`);
      if (!parses(answer)) {
        // An answer that is not JSON goes back as the error only, without the broken text.
        expect(m.requests[1].messages).toHaveLength(m.requests[0].messages.length + 1);
        expect(m.requests[1].messages.some((x) => x.role === "assistant")).toBe(false);
      } else {
        expect(m.requests[1].messages.at(-2)).toEqual({ role: "assistant", content: answer });
      }
      expect(out.origin).toBe("agent");
    });
  }

  it("falls back to three empty rows after 3 failed attempts", async () => {
    const m = scripted("not json");
    const out = await draft(draftInput, m.ctx);
    expect(m.requests).toHaveLength(3);
    expect(m.records.map((r) => r.ok)).toEqual([false, false, false]);
    expect(out.origin).toBe("none");
    expect(out.assumptions.map((a) => [a.key, a.low, a.base, a.high, a.origin])).toEqual([
      ["segment_share", null, null, null, "none"],
      ["price_per_month", null, null, null, "none"],
      ["capture_share", null, null, null, "none"],
    ]);
  });

  it("records a model error and retries with the same messages", async () => {
    const m = scripted(new ModelError("Ollama timed out after 240 s", 240000, "ollama", "test-model"), JSON.stringify(VALID_DRAFT));
    const out = await draft(draftInput, m.ctx);
    expect(m.records[0]).toMatchObject({ ok: false, error: "Ollama timed out after 240 s", promptTokens: null });
    expect(m.requests[1].messages).toEqual(m.requests[0].messages);
    expect(out.origin).toBe("agent");
  });

  it("with the drill, cuts attempt 1 in half, and attempt 2 passes with the full answer", async () => {
    const m = scripted(JSON.stringify(VALID_DRAFT));
    const out = await draft({ ...draftInput, drill: true }, m.ctx);
    expect(m.records).toHaveLength(2);
    expect(m.records[0]).toMatchObject({ attempt: 1, ok: false, drill: true });
    expect(m.records[0].error).toMatch(/^drill: answer cut in half before the check; schema: /);
    expect(m.records[1]).toMatchObject({ attempt: 2, ok: true, drill: false, error: null });
    // The retry gets the drill error but not the cut half: given back as its own
    // turn, the half answer made the real model write a price high of -1.
    expect(m.requests[1].messages.some((x) => x.role === "assistant")).toBe(false);
    const last = m.requests[1].messages.at(-1)!;
    expect(last.role).toBe("user");
    expect(last.content).toContain(`Your answer failed this check: ${m.records[0].error}`);
    expect(out.origin).toBe("agent");
    expect(out.assumptions[0].base).toBe(35);
  });
});

describe("classify step", () => {
  const list = shortlist(SAMPLE.description);
  const codes = list.map((g) => g.code);
  const picks = (...p: Array<[string, string]>) => JSON.stringify({ picks: p.map(([code, reason]) => ({ code, reason })) });
  const reason = "Firms in this group bill client projects by fee stage.";
  const third = codes.find((c) => c !== "M711" && c !== "M741")!;

  it("has M711 and M741 in the shortlist of the sample description", () => {
    expect(codes).toContain("M711");
    expect(codes).toContain("M741");
  });

  it("keeps the model's three picks in order with their reasons", async () => {
    const m = scripted(picks(["M711", reason], ["M741", reason], [third, reason]));
    const out = await classify({ description: SAMPLE.description, shortlist: list }, m.ctx);
    expect(out.origin).toBe("agent");
    expect(out.candidates.map((c) => [c.code, c.rank])).toEqual([
      ["M711", 1],
      ["M741", 2],
      [expect.any(String), 3],
    ]);
    expect(out.candidates[0]).toMatchObject({ display: "71.1", reason });
  });

  it("fails a code that is not in the shortlist", async () => {
    const m = scripted(picks(["Z999", reason], ["M741", reason], ["M711", reason]), picks(["M711", reason], ["M741", reason], [third, reason]));
    await classify({ description: SAMPLE.description, shortlist: list }, m.ctx);
    expect(m.records[0].error).toMatch(/^schema: picks\.0\.code: /);
    expect(m.records[1].ok).toBe(true);
  });

  it("fails a code picked twice and an invented number", async () => {
    const twice = scripted(picks(["M711", reason], ["M711", reason], ["M741", reason]));
    await classify({ description: SAMPLE.description, shortlist: list }, twice.ctx);
    expect(twice.records[0].error).toBe("check: picks.1.code M711 is picked twice");
    const invented = scripted(picks(["M711", "About 4000 firms here bill by fee stage."], ["M741", reason], [third, reason]));
    await classify({ description: SAMPLE.description, shortlist: list }, invented.ctx);
    expect(invented.records[0].error).toBe("check: picks.0.reason has the number 4000, which is not in the input");
  });

  it("falls back to the first 3 keyword matches after 3 failures", async () => {
    const m = scripted("{}");
    const out = await classify({ description: SAMPLE.description, shortlist: list }, m.ctx);
    expect(m.records).toHaveLength(3);
    expect(out.origin).toBe("keyword");
    expect(out.candidates.map((c) => c.code)).toEqual(codes.slice(0, 3));
    expect(out.candidates.every((c) => c.reason === KEYWORD_REASON)).toBe(true);
  });

  it("skips the model when fewer than 3 groups match", async () => {
    const m = scripted("{}");
    const out = await classify({ description: SAMPLE.description, shortlist: list.slice(0, 2) }, m.ctx);
    expect(m.requests).toHaveLength(0);
    expect(out).toMatchObject({ origin: "keyword", records: [] });
    expect(out.candidates).toHaveLength(2);
  });
});

describe("rework step", () => {
  const rejected = () => {
    const row = demoAssumptions()[0];
    return {
      ...row,
      status: "reworking" as const,
      rejections: [{ reason: "71.1 also counts engineering consultancies, architects are about 37 percent of it", at: "2026-12-13T10:00:00Z" }],
    };
  };
  const input = () => ({ description: SAMPLE.description, counts: DEMO_COUNTS, row: rejected() });

  it("gives revision 2 with the new values and keeps the rejection", async () => {
    const m = scripted(JSON.stringify(VALID_REWORK));
    const out = await rework(input(), m.ctx);
    expect(out.reworked).toBe(true);
    expect(out.row).toMatchObject({ key: "segment_share", low: 10, base: 15, high: 20, revision: 2, status: "pending", origin: "agent" });
    expect(out.row.rejections).toHaveLength(1);
    expect(m.requests[0].schemaName).toBe("reworked_assumption");
  });

  it("fails an answer that repeats the rejected values", async () => {
    const same = { ...VALID_REWORK, low: 25, base: 35, high: 45 };
    const m = scripted(JSON.stringify(same), JSON.stringify(VALID_REWORK));
    await rework(input(), m.ctx);
    expect(m.records[0].error).toBe("check: segment_share: low, base and high are the rejected values; change at least one");
  });

  it("keeps the old values with status pending after 3 failures", async () => {
    const m = scripted("[]");
    const out = await rework(input(), m.ctx);
    expect(out.reworked).toBe(false);
    expect(out.row).toMatchObject({ low: 25, base: 35, high: 45, revision: 1, status: "pending" });
  });
});

describe("questions step", () => {
  const assumptions = demoAssumptions("approved");
  const market = computeMarket(DEMO_COUNTS, assumptions)!;
  const input = { counts: DEMO_COUNTS, assumptions, market };

  it("tells the model which bar is widest and accepts 3 valid questions", async () => {
    const m = scripted(JSON.stringify(validQuestions("capture_share")));
    const out = await questions(input, m.ctx);
    expect(m.requests[0].messages.at(-1)!.content).toContain("At least one question must target capture_share");
    expect(out.missing).toBe(false);
    expect(out.questions.map((q) => q.target)).toEqual(["capture_share", "segment_share", "data"]);
  });

  it("fails when no question targets the widest bar", async () => {
    const m = scripted(JSON.stringify(validQuestions("price_per_month")), JSON.stringify(validQuestions("capture_share")));
    await questions(input, m.ctx);
    expect(m.records[0].error).toBe("check: no question targets capture_share, the assumption with the widest bar");
  });

  it("fails a question without a question mark", async () => {
    const q = validQuestions("capture_share");
    q.questions[1].question = "Tell us how many firms are architects.";
    const m = scripted(JSON.stringify(q), JSON.stringify(validQuestions("capture_share")));
    await questions(input, m.ctx);
    expect(m.records[0].error).toBe('check: questions.1.question must end with "?"');
  });

  it("gives an empty list marked missing after 3 failures", async () => {
    const m = scripted("nope");
    const out = await questions(input, m.ctx);
    expect(out).toMatchObject({ questions: [], missing: true });
    expect(m.records).toHaveLength(3);
  });
});
