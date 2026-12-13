// Step 5: the model writes the three questions an investor will ask about this slide,
// aimed at the assumption that moves SOM most and at the gaps in the counts.
// Fallback: no questions, and the slide says they are missing.
import { z } from "zod";
import type { Assumption, Counts, InvestorQuestion, Market } from "@/lib/types";
import { type AttemptRecord, type StepContext, inventedNumber, numberSet, promptText, runChecked } from "../attempts";
import type { ChatMessage } from "../llm";
import { formatInt } from "../market";
import { NUMBER_RULE, PERCENT_RULE, countsBlock, describeRow } from "./shared";

export interface QuestionsResult {
  questions: InvestorQuestion[];
  missing: boolean;
  records: AttemptRecord[];
}

const TARGETS = ["segment_share", "price_per_month", "capture_share", "data"] as const;

export function questionsMessages(counts: Counts, assumptions: Assumption[], market: Market): ChatMessage[] {
  const bars = market.sensitivity.map(
    (b) =>
      `- ${b.key} (${b.label}): SOM goes from ${formatInt(b.somAtLow)} to ${formatInt(b.somAtHigh)} EUR, a swing of ${formatInt(b.swing)} EUR${b.widest ? " (the widest bar)" : ""}`,
  );
  return [
    {
      role: "system",
      content:
        "You are a seed investor reading the market slide of a B2B startup. " +
        "Ask the questions that test its weakest points. Answer with JSON only.",
    },
    {
      role: "user",
      content: [
        countsBlock(counts),
        "",
        "Assumptions the founder approved:",
        ...assumptions.map((a) => `- ${describeRow(a)}${a.origin === "founder" ? " (set by the founder)" : ""}`),
        PERCENT_RULE,
        "",
        `Market in EUR per year (base case): TAM ${formatInt(market.tam.base)}, SAM ${formatInt(market.sam.base)}, SOM ${formatInt(market.som.base)}`,
        "Sensitivity of SOM to each assumption, from low to high with the others at base:",
        ...bars,
        "",
        "Write exactly 3 questions an investor will ask about this slide.",
        `At least one question must target ${market.sensitivity.find((b) => b.widest)?.key}, the assumption with the widest bar.`,
        'Use target "data" for a question about the counts: the year, the activity group being wider than the buyers, withheld or estimated cells.',
        '- question: one question ending with "?", at most 300 characters.',
        "- target: segment_share, price_per_month, capture_share or data.",
        "- why: one sentence of at most 300 characters that says why the question matters for this slide.",
        NUMBER_RULE,
      ].join("\n"),
    },
  ];
}

export async function questions(
  input: { counts: Counts; assumptions: Assumption[]; market: Market },
  ctx: StepContext,
): Promise<QuestionsResult> {
  const schema = z.strictObject({
    questions: z
      // maxLength caps the strings in Ollama's grammar (see rowFields in shared.ts).
      .array(z.strictObject({ question: z.string().max(300), target: z.enum(TARGETS), why: z.string().max(300) }))
      .length(3),
  });
  const messages = questionsMessages(input.counts, input.assumptions, input.market);
  const allowed = numberSet(promptText(messages));
  const widest = input.market.sensitivity.find((b) => b.widest)?.key;

  const { value, records } = await runChecked({
    step: "questions",
    ctx,
    messages,
    schema,
    schemaName: "investor_questions",
    check: (out) => {
      for (const [i, q] of out.questions.entries()) {
        const question = q.question.trim();
        if (!question.endsWith("?")) return `questions.${i}.question must end with "?"`;
        if (question.length > 300) return `questions.${i}.question is longer than 300 characters`;
        const why = q.why.trim();
        if (!why) return `questions.${i}.why is empty`;
        if (why.length > 300) return `questions.${i}.why is longer than 300 characters`;
        for (const field of ["question", "why"] as const) {
          const n = inventedNumber(q[field], allowed);
          if (n !== null) return `questions.${i}.${field} has the number ${n}, which is not in the input`;
        }
      }
      if (widest && !out.questions.some((q) => q.target === widest)) {
        return `no question targets ${widest}, the assumption with the widest bar`;
      }
      return null;
    },
  });

  if (!value) return { questions: [], missing: true, records };
  return {
    questions: value.questions.map((q) => ({ question: q.question.trim(), target: q.target, why: q.why.trim() })),
    missing: false,
    records,
  };
}
