// The rule set every model step shares: up to 3 attempts, a JSON schema check, then
// the step's semantic checks in code. Attempt 1 runs at temperature 0.2; attempts 2
// and 3 run at 0.5 with the failed answer and the error added to the messages.
import { z } from "zod";
import type { Provider, StepName } from "@/lib/types";
import { GROQ_MAX_RETRY_WAIT_MS } from "./config";
import { type ChatMessage, ModelError, type ModelFn } from "./llm";

export const MAX_ATTEMPTS = 3;

export interface AttemptRecord {
  step: StepName;
  attempt: number;
  provider: Provider;
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
  ms: number;
  ok: boolean;
  error: string | null;
  drill: boolean;
  at: string;
}

// What a step needs from its caller. The workflow passes the real model and writes the
// records to SQLite; tests pass a test double and collect the records.
export interface StepContext {
  model: ModelFn;
  onAttempt?: (attempt: number) => void;
  onRecord?: (record: AttemptRecord) => void;
  sleep?: (ms: number) => Promise<void>;
}

export interface CheckedResult<T> {
  value: T | null; // null when all 3 attempts failed
  records: AttemptRecord[];
}

// The JSON schema sent to the model, from the zod schema.
export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const out = z.toJSONSchema(schema) as Record<string, unknown>;
  delete out.$schema;
  return out;
}

function issueText(issue: z.core.$ZodIssue): string {
  const path = issue.path.map(String).join(".");
  const msg =
    issue.code === "invalid_type"
      ? `expected ${issue.expected}`
      : issue.code === "unrecognized_keys"
        ? `unexpected key ${issue.keys.join(", ")}`
        : issue.message;
  return path ? `${path}: ${msg}` : msg;
}

function stripFences(text: string): string {
  const t = text.trim();
  const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return m ? m[1] : t;
}

// A cut answer goes back to the model on the retry only when it still parses.
// Measured on 2026-12-13 against qwen3:4b on the CPU with the drill: when the
// retry got the drill's half answer as its own turn, it wrote the price row with
// "high": -1 in 2 of 4 drafts, and in the integrator's demo run all 3 attempts
// failed, which left Review with empty rows.
function isJson(content: string): boolean {
  try {
    JSON.parse(stripFences(content));
    return true;
  } catch {
    return false;
  }
}

// Parses and validates one answer. Returns the value or a message that starts with
// "schema:" (bad JSON or wrong shape) or "check:" (a semantic rule failed).
export function validate<T>(
  content: string,
  schema: z.ZodType<T>,
  check: (value: T) => string | null,
): { value: T } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(stripFences(content));
  } catch (err) {
    return { error: `schema: ${(err as Error).message}` };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { error: `schema: ${issueText(parsed.error.issues[0])}` };
  const problem = check(parsed.data);
  if (problem) return { error: `check: ${problem}` };
  return { value: parsed.data };
}

export async function runChecked<T>(opts: {
  step: StepName;
  ctx: StepContext;
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  schemaName: string;
  check: (value: T) => string | null;
  cutFirstAnswer?: boolean; // the drill: attempt 1's answer is cut in half before the check
}): Promise<CheckedResult<T>> {
  const { step, ctx } = opts;
  const sleep = ctx.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const format = jsonSchema(opts.schema);
  const records: AttemptRecord[] = [];
  // answer is null when the failed answer was not JSON at all (cut, or the drill's
  // half); the retry then gets the error without the broken text.
  let previous: { answer: string | null; error: string } | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    ctx.onAttempt?.(attempt);
    const messages = [...opts.messages];
    if (previous) {
      if (previous.answer !== null) messages.push({ role: "assistant", content: previous.answer });
      messages.push({
        role: "user",
        content: `Your answer failed this check: ${previous.error}\nReturn the whole answer again as JSON that matches the schema, with that problem fixed.`,
      });
    }
    const at = () => new Date().toISOString();
    try {
      const reply = await ctx.model({
        messages,
        schema: format,
        schemaName: opts.schemaName,
        temperature: attempt === 1 ? 0.2 : 0.5,
      });
      const drill = attempt === 1 && !!opts.cutFirstAnswer;
      const full = reply.content.trim();
      const content = drill ? full.slice(0, Math.floor(full.length / 2)) : reply.content;
      const outcome = validate(content, opts.schema, opts.check);
      const error = drill
        ? `drill: answer cut in half before the check${"error" in outcome ? `; ${outcome.error}` : ""}`
        : "error" in outcome
          ? outcome.error
          : null;
      const record: AttemptRecord = {
        step,
        attempt,
        provider: reply.provider,
        model: reply.model,
        promptTokens: reply.promptTokens,
        completionTokens: reply.completionTokens,
        ms: reply.ms,
        ok: error === null,
        error,
        drill,
        at: at(),
      };
      records.push(record);
      ctx.onRecord?.(record);
      if ("value" in outcome && error === null) return { value: outcome.value, records };
      previous = { answer: isJson(content) ? content : null, error: error ?? "unknown" };
    } catch (err) {
      const e = err instanceof ModelError ? err : null;
      const record: AttemptRecord = {
        step,
        attempt,
        provider: e?.provider ?? "ollama",
        model: e?.model ?? "",
        promptTokens: null,
        completionTokens: null,
        ms: e?.ms ?? 0,
        ok: false,
        error: e ? e.message : `model call failed: ${(err as Error)?.message ?? String(err)}`,
        drill: false,
        at: at(),
      };
      records.push(record);
      ctx.onRecord?.(record);
      // No answer to show the model; retry with the same messages.
      previous = null;
      if (e?.retryAfterMs && attempt < MAX_ATTEMPTS) {
        await sleep(Math.min(e.retryAfterMs, GROQ_MAX_RETRY_WAIT_MS));
      }
    }
  }
  return { value: null, records };
}

// ---- Checks shared by the steps ----

// Numbers as written in text: "95,095" and "95095" are the same number; "1,5" is 1.5.
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
    let s = m[0];
    s = s.replace(/,(?=\d{3}(?:\D|$))/g, ""); // thousands separators
    s = s.replace(/,/g, ".");
    const parts = s.split(".");
    if (parts.length > 2) s = parts.join(""); // "1.234.567" written with dots
    const n = Number(s);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

export function numberSet(...texts: string[]): Set<number> {
  const set = new Set<number>();
  for (const t of texts) for (const n of numbersIn(t)) set.add(n);
  return set;
}

// The first number in text that is not in allowed, or null.
export function inventedNumber(text: string, allowed: Set<number>): number | null {
  for (const n of numbersIn(text)) if (!allowed.has(n)) return n;
  return null;
}

// The text the model was given on attempt 1. A number may appear in an answer's
// text only if it appears here (or in the answer's own values, where a step allows it).
export function promptText(messages: ChatMessage[]): string {
  return messages.map((m) => m.content).join("\n");
}
