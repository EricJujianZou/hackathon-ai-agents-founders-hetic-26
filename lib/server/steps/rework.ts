// Gate 2 rework: the model redrafts one rejected row from the old values and the
// founder's reason. Fallback: the old values stay and the row goes back to pending.
import { z } from "zod";
import type { Assumption, Counts } from "@/lib/types";
import { type AttemptRecord, type StepContext, numberSet, promptText, runChecked } from "../attempts";
import type { ChatMessage } from "../llm";
import { KEY_RULES, NUMBER_RULE, PERCENT_RULE, WORDS_ASK, agentRow, checkRow, countsBlock, describeRow, rowFields } from "./shared";

export const REWORK_FAILED_TEXT = "The agent could not rework this row. Edit it yourself or approve it.";

export interface ReworkResult {
  row: Assumption;
  reworked: boolean;
  records: AttemptRecord[];
}

export function reworkMessages(description: string, counts: Counts, row: Assumption): ChatMessage[] {
  const reasons = row.rejections.map((r, i) => `${i + 1}. ${r.reason}`);
  return [
    {
      role: "system",
      content:
        "You redraft one assumption of a bottom-up market size after the founder rejected it. " +
        "Take the founder's reason seriously: it is the founder's knowledge of the market. " +
        "Code computes the market figures; you never write a market size. Answer with JSON only.",
    },
    {
      role: "user",
      content: [
        "Product description:",
        `"""${description}"""`,
        "",
        countsBlock(counts),
        "",
        `Rejected assumption: ${describeRow(row)}`,
        `Rule: ${KEY_RULES[row.key]}`,
        PERCENT_RULE,
        "The founder's reasons for rejecting it, oldest first:",
        ...reasons,
        "",
        "Give new low, base and high values (low <= base <= high) that answer the latest reason, and change at least one of them.",
        `- reason: one short sentence of at most ${WORDS_ASK} words that says why the new values fit the founder's reason. Do not list the old or new values; the page shows them next to the reason.`,
        `- challenge: one short question of at most ${WORDS_ASK} words the founder should check before approving the new values, ending with "?".`,
        NUMBER_RULE,
      ].join("\n"),
    },
  ];
}

export async function rework(
  input: { description: string; counts: Counts; row: Assumption },
  ctx: StepContext,
): Promise<ReworkResult> {
  const { row } = input;
  const schema = z.strictObject(rowFields);
  const messages = reworkMessages(input.description, input.counts, row);
  const allowed = numberSet(promptText(messages));

  const { value, records } = await runChecked({
    step: "rework",
    ctx,
    messages,
    schema,
    schemaName: "reworked_assumption",
    check: (out) => {
      const problem = checkRow(out, row.key, allowed, row.key);
      if (problem) return problem;
      if (out.low === row.low && out.base === row.base && out.high === row.high) {
        return `${row.key}: low, base and high are the rejected values; change at least one`;
      }
      return null;
    },
  });

  if (!value) {
    return { row: { ...row, status: "pending" }, reworked: false, records };
  }
  return { row: agentRow(row.key, value, row.revision + 1, row.rejections), reworked: true, records };
}
