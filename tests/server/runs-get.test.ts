// GET /api/runs/:id: 404, the gate 2 shape of the contract example, and the restart sweep.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/runs/[id]/route";
import { RESTART_MESSAGE, sweepRuns, updateRun } from "@/lib/server/runs";
import { RUN_KEYS, cleanUp, createSample, freshState, getRun, jsonRequest, params, runInReview, settled } from "./helpers";

vi.mock("@/lib/server/llm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/llm")>();
  const { fakeChat } = await import("./helpers");
  return { ...real, chat: vi.fn(fakeChat) };
});

beforeEach(freshState);
afterEach(cleanUp);

describe("GET /api/runs/:id", () => {
  it("answers 404 for an unknown id", async () => {
    const res = await GET(jsonRequest("/api/runs/r7k2m9x4qa"), params({ id: "r7k2m9x4qa" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "No run with id r7k2m9x4qa" } });
  });

  it("gives the gate 2 run of the contract example after the drill", async () => {
    const run = await runInReview(true);
    const res = await GET(jsonRequest(`/api/runs/${run.id}`), params({ id: run.id }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(RUN_KEYS);
    expect(body).toMatchObject({
      status: "review",
      progress: null,
      drill: true,
      choice: { nace: "M711", bands: ["10-19", "20-49"] },
      counts: {
        group: { code: "M711", display: "71.1" },
        geo: "FR",
        geoLabel: "France",
        total: { band: "TOTAL", value: 95095, flag: null, flagLabel: null },
        bands: [
          { band: "10-19", value: 2836, flag: null, flagLabel: null },
          { band: "20-49", value: 1433, flag: null, flagLabel: null },
        ],
        bandsSum: 4269,
        withheldBands: [],
        source: { dataset: "sbs_sc_ovw", indicator: "ENT_NR", year: 2024, origin: "snapshot", snapshotDate: "2026-12-13" },
      },
      market: {
        currency: "EUR",
        tam: { low: 11126115, base: 19570551, high: 35432397 },
        sam: { low: 499473, base: 878560, high: 1590629 },
        som: { low: 9989, base: 43928, high: 159063 },
        allApproved: false,
      },
      result: null,
      error: null,
    });
    expect(body.assumptions.map((a: { key: string; status: string; origin: string; revision: number }) => [a.key, a.status, a.origin, a.revision])).toEqual([
      ["segment_share", "pending", "agent", 1],
      ["price_per_month", "pending", "agent", 1],
      ["capture_share", "pending", "agent", 1],
    ]);
    // classify, then the drill: draft attempt 1 cut in half, attempt 2 passes.
    expect(body.calls.map((c: { id: number; step: string; attempt: number; ok: boolean; drill: boolean }) => [c.id, c.step, c.attempt, c.ok, c.drill])).toEqual([
      [1, "classify", 1, true, false],
      [2, "draft", 1, false, true],
      [3, "draft", 2, true, false],
    ]);
    expect(body.calls[1].error).toMatch(/^drill: answer cut in half before the check; schema: /);
    expect(body.stats).toMatchObject({ provider: "ollama", modelCalls: 3, promptTokens: 300, completionTokens: 120, handMinutes: null });
    const texts = body.events.map((e: { text: string }) => e.text);
    expect(texts).toContain("Founder picked 71.1 with bands 10 to 19 and 20 to 49");
    expect(texts).toContain("Eurostat could not be reached; using the snapshot of 2026-12-13");
    expect(texts).toContain("Attempt 1 was cut in half on purpose (drill) and failed the check; retrying with the error");
  });

  it("copies HAND_MINUTES into stats", async () => {
    vi.stubEnv("HAND_MINUTES", "95");
    const run = await createSample();
    expect((await getRun(run.id)).stats.handMinutes).toBe(95);
    vi.unstubAllEnvs();
  });
});

describe("restart sweep", () => {
  it("fails a run left in a running step and puts a reworking row back to pending", async () => {
    const run = await createSample();
    await settled();
    updateRun(run.id, (r) => {
      r.status = "drafting";
    });
    const review = await runInReview();
    updateRun(review.id, (r) => {
      r.assumptions[0].status = "reworking";
      r.progress = { step: "rework", label: "Reworking segment share", attempt: 1, maxAttempts: 3, startedAt: new Date().toISOString(), queuedBehind: 0 };
    });
    expect(sweepRuns()).toEqual({ failed: 1, deleted: 0 });
    expect(await getRun(run.id)).toMatchObject({ status: "failed", progress: null, error: { code: "internal", message: RESTART_MESSAGE } });
    const after = await getRun(review.id);
    expect(after.status).toBe("review");
    expect(after.progress).toBeNull();
    expect(after.assumptions[0].status).toBe("pending");
  });

  it("deletes runs older than 30 days", async () => {
    const run = await createSample();
    await settled();
    const later = new Date(Date.now() + 31 * 24 * 3600 * 1000);
    expect(sweepRuns(later).deleted).toBe(1);
    const res = await GET(jsonRequest(`/api/runs/${run.id}`), params({ id: run.id }));
    expect(res.status).toBe(404);
  });
});
