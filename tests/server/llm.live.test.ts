// Opt-in live test of the model provider (Ollama by default, Groq with LLM_PROVIDER=groq
// and LIVE_PROVIDER=groq). Skipped unless LIVE=1. Run by hand once the model is pulled:
//   LIVE=1 npx vitest run tests/server/llm.live.test.ts
// Both providers are free: Ollama runs on this machine, Groq is an optional free tier.
import { beforeAll, describe, expect, it } from "vitest";
import { chat, llmConfig } from "@/lib/server/llm";
import { draft } from "@/lib/server/steps/draft";
import { DEMO_COUNTS } from "./helpers";
import { SAMPLE } from "@/lib/types";

describe.skipIf(process.env.LIVE !== "1")("model live", () => {
  beforeAll(() => {
    // setup.ts forces ollama for the offline tests; a live Groq check sets it back.
    if (process.env.LIVE_PROVIDER === "groq") process.env.LLM_PROVIDER = "groq";
  });

  it("answers JSON that matches a small schema", { timeout: 300_000 }, async () => {
    const reply = await chat({
      messages: [{ role: "user", content: 'Answer with JSON: {"ok": true}' }],
      schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
      schemaName: "ok_check",
      temperature: 0.2,
    });
    expect(JSON.parse(reply.content)).toEqual({ ok: true });
    expect(reply.model).toBe(llmConfig().model);
    expect(reply.ms).toBeGreaterThan(0);
  });

  it("drafts the three assumptions for the sample within 3 attempts", { timeout: 900_000 }, async () => {
    const out = await draft(
      { description: SAMPLE.description, counts: DEMO_COUNTS, drill: false },
      { model: chat },
    );
    for (const r of out.records) console.log(`draft attempt ${r.attempt}: ok=${r.ok} ${r.ms} ms ${r.error ?? ""}`);
    expect(out.origin).toBe("agent");
    expect(out.assumptions.map((a) => a.key)).toEqual(["segment_share", "price_per_month", "capture_share"]);
  });
});
