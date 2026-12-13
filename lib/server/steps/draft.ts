// Step 3: the model drafts low, base and high values for the three assumptions,
// each with a reason and a challenge question. Fallback: three empty rows the
// founder fills with edit.
import { z } from "zod";
import type { Assumption, AssumptionKey, Counts } from "@/lib/types";
import { type AttemptRecord, type StepContext, numberSet, promptText, runChecked } from "../attempts";
import type { ChatMessage } from "../llm";
import { ASSUMPTION_KEYS } from "../market";
import { KEY_RULES, NUMBER_RULE, PERCENT_RULE, WORDS_ASK, agentRow, checkRow, countsBlock, emptyRows, rowFields } from "./shared";

export interface DraftResult {
  assumptions: Assumption[];
  origin: "agent" | "none";
  records: AttemptRecord[];
}

export function draftMessages(description: string, counts: Counts): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "You draft the assumptions of a bottom-up market size for a B2B product. " +
        "Code computes TAM, SAM and SOM from official Eurostat enterprise counts and your assumptions; you never write a market size. " +
        "A founder reviews every value you give. Answer with JSON only.",
    },
    {
      role: "user",
      content: [
        "Product description:",
        `"""${description}"""`,
        "",
        countsBlock(counts),
        "",
        "Draft these three assumptions, once each, with low, base and high values (low <= base <= high):",
        ...ASSUMPTION_KEYS.map((k) => `- ${KEY_RULES[k]}`),
        PERCENT_RULE,
        "For each assumption also write:",
        `- reason: one short sentence of at most ${WORDS_ASK} words that explains the values.`,
        `- challenge: one short question of at most ${WORDS_ASK} words the founder should check before approving the values, ending with "?".`,
        NUMBER_RULE,
      ].join("\n"),
    },
  ];
}

export async function draft(
  input: { description: string; counts: Counts; drill: boolean },
  ctx: StepContext,
): Promise<DraftResult> {
  const schema = z.strictObject({
    assumptions: z
      .array(z.strictObject({ key: z.enum(ASSUMPTION_KEYS as [AssumptionKey, ...AssumptionKey[]]), ...rowFields }))
      .length(3),
  });
  const messages = draftMessages(input.description, input.counts);
  const allowed = numberSet(promptText(messages));

  const { value, records } = await runChecked({
    step: "draft",
    ctx,
    messages,
    schema,
    schemaName: "assumptions",
    cutFirstAnswer: input.drill,
    check: (out) => {
      const seen = new Set<AssumptionKey>();
      for (const [i, row] of out.assumptions.entries()) {
        if (seen.has(row.key)) return `assumptions.${i}.key ${row.key} appears twice`;
        seen.add(row.key);
        const problem = checkRow(row, row.key, allowed, `assumptions.${i}`);
        if (problem) return problem;
      }
      const missing = ASSUMPTION_KEYS.find((k) => !seen.has(k));
      return missing ? `assumptions has no ${missing}` : null;
    },
  });

  if (!value) return { assumptions: emptyRows(), origin: "none", records };
  const byKey = new Map(value.assumptions.map((r) => [r.key, r]));
  return {
    assumptions: ASSUMPTION_KEYS.map((k) => agentRow(k, byKey.get(k)!, 1, [])),
    origin: "agent",
    records,
  };
}
