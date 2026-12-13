// Step 1: the model picks the 3 activity groups whose firms would buy the product,
// from the keyword shortlist. Fallback: the top 3 of the shortlist.
import { z } from "zod";
import type { ActivityCandidate, NaceGroup } from "@/lib/types";
import { type AttemptRecord, type StepContext, inventedNumber, numberSet, promptText, runChecked } from "../attempts";
import type { ChatMessage } from "../llm";
import { NUMBER_RULE, plainText, wholeSentences } from "./shared";

const PICK_REASON_MAX = 200;

export const KEYWORD_REASON = "Matched by keyword; the model did not answer";

export interface ClassifyResult {
  candidates: ActivityCandidate[];
  origin: "agent" | "keyword";
  records: AttemptRecord[];
}

export function classifyMessages(description: string, shortlist: NaceGroup[]): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "You sort a B2B product into the official NACE activity groups that Eurostat counts enterprises in. " +
        "Pick the groups whose firms would buy and use the product, not the groups of firms that make software. " +
        "Answer with JSON only.",
    },
    {
      role: "user",
      content: [
        "Product description:",
        `"""${description}"""`,
        "",
        "Activity groups (code, number, official label):",
        ...shortlist.map((g) => `- ${g.code} ${g.display} ${g.label}`),
        "",
        "Pick exactly 3 different codes from this list, the best buyer group first.",
        "For each, write a reason of one sentence (10 to 200 characters) that says why firms in that group would buy the product.",
        NUMBER_RULE,
      ].join("\n"),
    },
  ];
}

export function keywordCandidates(shortlist: NaceGroup[]): ActivityCandidate[] {
  return shortlist.slice(0, 3).map((g, i) => ({ ...g, rank: (i + 1) as 1 | 2 | 3, reason: KEYWORD_REASON }));
}

export async function classify(
  input: { description: string; shortlist: NaceGroup[] },
  ctx: StepContext,
): Promise<ClassifyResult> {
  const { shortlist } = input;
  if (shortlist.length < 3) {
    return { candidates: keywordCandidates(shortlist), origin: "keyword", records: [] };
  }
  const codes = shortlist.map((g) => g.code) as [string, ...string[]];
  const schema = z.strictObject({
    // maxLength caps the string in Ollama's grammar (see rowFields in shared.ts).
    picks: z.array(z.strictObject({ code: z.enum(codes), reason: z.string().max(PICK_REASON_MAX) })).length(3),
  });
  const messages = classifyMessages(input.description, shortlist);
  const allowed = numberSet(promptText(messages));
  const byCode = new Map(shortlist.map((g) => [g.code, g]));

  const { value, records } = await runChecked({
    step: "classify",
    ctx,
    messages,
    schema,
    schemaName: "activity_picks",
    check: (out) => {
      const seen = new Set<string>();
      for (const [i, p] of out.picks.entries()) {
        if (!byCode.has(p.code)) return `picks.${i}.code ${p.code} is not in the shortlist`;
        if (seen.has(p.code)) return `picks.${i}.code ${p.code} is picked twice`;
        seen.add(p.code);
        const reason = wholeSentences(p.reason, PICK_REASON_MAX);
        if (reason.cut) return `picks.${i}.reason was cut at ${PICK_REASON_MAX} characters`;
        const len = reason.text.length;
        if (len < 10 || len > PICK_REASON_MAX) return `picks.${i}.reason must be 10 to 200 characters`;
        const n = inventedNumber(reason.text, allowed);
        if (n !== null) return `picks.${i}.reason has the number ${n}, which is not in the input`;
      }
      return null;
    },
  });

  if (!value) return { candidates: keywordCandidates(shortlist), origin: "keyword", records };
  return {
    candidates: value.picks.map((p, i) => ({
      ...byCode.get(p.code)!,
      rank: (i + 1) as 1 | 2 | 3,
      reason: plainText(wholeSentences(p.reason, PICK_REASON_MAX).text),
    })),
    origin: "agent",
    records,
  };
}
