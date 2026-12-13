// Model text is stored without em or en dashes and without assumption keys, because
// the design audit failed the Slide on a model question that read "firms with
// 10–19 employees" and noted "capture_share" in a question's reason.
import { describe, expect, it } from "vitest";
import type { StepContext } from "@/lib/server/attempts";
import { computeMarket } from "@/lib/server/market";
import { slideMarkdown } from "@/lib/server/slide";
import { classify } from "@/lib/server/steps/classify";
import { draft } from "@/lib/server/steps/draft";
import { questions, questionsMessages } from "@/lib/server/steps/questions";
import { rework } from "@/lib/server/steps/rework";
import { plainText } from "@/lib/server/steps/shared";
import { shortlist } from "@/lib/server/nace";
import { SAMPLE } from "@/lib/types";
import { DEMO_COUNTS, VALID_DRAFT, VALID_REWORK, demoAssumptions, validQuestions } from "./helpers";

const DASHES = /[‒-―]/;

function answering(content: string): StepContext {
  return {
    model: async () => ({ content, promptTokens: 1, completionTokens: 1, ms: 1, provider: "ollama", model: "test-model" }),
  };
}

describe("plainText", () => {
  it("writes a range of numbers with 'to'", () => {
    expect(plainText("Ask firms with 10–19 employees and 20 — 49 employees.")).toBe(
      "Ask firms with 10 to 19 employees and 20 to 49 employees.",
    );
  });
  it("turns an em dash or a spaced en dash into a comma", () => {
    expect(plainText("Small practices—mostly partners—bill by stage.")).toBe("Small practices, mostly partners, bill by stage.");
    expect(plainText("Small practices – mostly partners – bill by stage.")).toBe("Small practices, mostly partners, bill by stage.");
    expect(plainText("The share is low — .")).toBe("The share is low.");
  });
  it("turns an en dash inside a word into a hyphen", () => {
    expect(plainText("small–medium firms")).toBe("small-medium firms");
  });
  it("names assumptions in plain words", () => {
    expect(plainText("A higher capture_share needs a sales team; segment_share and price_per_month are close.")).toBe(
      "A higher capture share needs a sales team; segment share and price per month are close.",
    );
  });
  it("leaves plain text and numbers as they are", () => {
    const text = "Group 71.1 has 95,095 firms, and 1,5 percent is 1.5 percent.";
    expect(plainText(text)).toBe(text);
  });
});

describe("model text stored by each step", () => {
  it("classify reasons", async () => {
    const list = shortlist(SAMPLE.description);
    const picks = list.slice(0, 3).map((g) => ({ code: g.code, reason: "Architecture firms—the buyers—are in this group." }));
    const out = await classify({ description: SAMPLE.description, shortlist: list }, answering(JSON.stringify({ picks })));
    expect(out.origin).toBe("agent");
    for (const c of out.candidates) expect(c.reason).toBe("Architecture firms, the buyers, are in this group.");
  });

  it("draft reasons and challenges", async () => {
    const d = structuredClone(VALID_DRAFT);
    d.assumptions[0].reason = "Firms with 10–19 employees fit best — segment_share stays modest.";
    d.assumptions[2].challenge = "Can a founder–led sale reach these firms?";
    const out = await draft({ description: SAMPLE.description, counts: DEMO_COUNTS, drill: false }, answering(JSON.stringify(d)));
    expect(out.origin).toBe("agent");
    expect(out.assumptions[0].reason).toBe("Firms with 10 to 19 employees fit best, segment share stays modest.");
    expect(out.assumptions[2].challenge).toBe("Can a founder-led sale reach these firms?");
    for (const a of out.assumptions) expect(`${a.reason} ${a.challenge}`).not.toMatch(DASHES);
  });

  it("rework reason and challenge", async () => {
    const row = { ...demoAssumptions()[0], status: "reworking" as const, rejections: [{ reason: "Architects are about 37 percent of 71.1", at: "x" }] };
    const answer = { ...VALID_REWORK, challenge: "Do firms with 10–19 employees bill by stage?" };
    const out = await rework({ description: SAMPLE.description, counts: DEMO_COUNTS, row }, answering(JSON.stringify(answer)));
    expect(out.reworked).toBe(true);
    expect(out.row.challenge).toBe("Do firms with 10 to 19 employees bill by stage?");
  });

  it("investor questions and the slide Markdown", async () => {
    const assumptions = demoAssumptions("approved");
    const market = computeMarket(DEMO_COUNTS, assumptions)!;
    const widest = market.sensitivity.find((b) => b.widest)!.key;
    const q = validQuestions(widest);
    q.questions[1].question = "How many firms with 10–19 employees are architecture practices?";
    q.questions[0].why = "The capture_share bar is the widest — it moves SOM most.";
    const out = await questions({ counts: DEMO_COUNTS, assumptions, market }, answering(JSON.stringify(q)));
    expect(out.missing).toBe(false);
    expect(out.questions[1].question).toBe("How many firms with 10 to 19 employees are architecture practices?");
    expect(out.questions[0].why).toBe("The capture share bar is the widest, it moves SOM most.");
    const md = slideMarkdown({
      description: SAMPLE.description,
      counts: DEMO_COUNTS,
      assumptions,
      market,
      questions: out.questions,
      questionsMissing: false,
      stats: { provider: "ollama", model: "m", modelCalls: 1, promptTokens: 1, completionTokens: 1 },
    });
    expect(md).not.toMatch(DASHES);
    expect(md).not.toMatch(/capture_share|segment_share|price_per_month/);
  });

  it("the questions prompt asks for gaps, not for counts the slide shows", () => {
    const assumptions = demoAssumptions("approved");
    const market = computeMarket(DEMO_COUNTS, assumptions)!;
    const text = questionsMessages(DEMO_COUNTS, assumptions, market)[1].content;
    expect(text).toContain("never ask for a count it gives");
    expect(text).toContain("not by its key");
  });
});
