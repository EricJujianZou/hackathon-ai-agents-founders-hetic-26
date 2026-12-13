// Step 5: the model writes the three questions an investor will ask about this slide,
// aimed at the assumption that moves SOM most and at the gaps in the counts.
// Fallback: no questions, and the slide says they are missing.
import { z } from "zod";
import type { Assumption, Counts, InvestorQuestion, Market } from "@/lib/types";
import { type AttemptRecord, type StepContext, inventedNumber, numberSet, promptText, runChecked } from "../attempts";
import type { ChatMessage } from "../llm";
import { formatInt } from "../market";
import { NUMBER_RULE, PERCENT_RULE, WORDS_ASK, countsBlock, describeRow, fitText } from "./shared";

const TEXT_MAX = 300;

/** Question and why as the founder sees them (see fitText). */
function fitQuestion(q: { question: string; why: string }) {
  return { question: fitText(q.question, TEXT_MAX, "question"), why: fitText(q.why, TEXT_MAX, "statement") };
}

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
        'Use target "data" for a question about a gap in the counts: the year, the activity group being wider than the buyers, withheld or estimated cells.',
        "The slide already shows every count above, so never ask for a count it gives.",
        "In question and why, name an assumption in plain words, not by its key.",
        `- question: one question of at most ${WORDS_ASK} words, ending with "?".`,
        "- target: segment_share, price_per_month, capture_share or data.",
        `- why: one sentence of at most ${WORDS_ASK} words that says why the question matters for this slide.`,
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
      .array(
        z.strictObject({ question: z.string().max(TEXT_MAX), target: z.enum(TARGETS), why: z.string().max(TEXT_MAX) }),
      )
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
        const fitted = fitQuestion(q);
        for (const field of ["question", "why"] as const) {
          if (fitted[field].problem) return `questions.${i}.${field} ${fitted[field].problem}`;
        }
        if (!fitted.question.text.endsWith("?")) return `questions.${i}.question must end with "?"`;
        if (!fitted.why.text) return `questions.${i}.why is empty`;
        for (const field of ["question", "why"] as const) {
          const n = inventedNumber(fitted[field].text, allowed);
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
    questions: value.questions.map((q) => {
      const fitted = fitQuestion(q);
      return { question: fitted.question.text, target: q.target, why: fitted.why.text };
    }),
    missing: false,
    records,
  };
}
