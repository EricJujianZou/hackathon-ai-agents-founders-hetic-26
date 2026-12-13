// A step that ends after its run has moved on must not change the run.
// Seen in the quality stage: a second app server on the same data/app.db ran the
// startup sweep, which failed a run while the first server's classify call was
// still running. The classify step then wrote pick_activity over the failed status,
// and the page showed neither the candidates nor the error.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RESTART_MESSAGE, sweepRuns } from "@/lib/server/runs";
import {
  act,
  cleanUp,
  createSample,
  finalize,
  freshState,
  getRun,
  model,
  pick,
  runInReview,
  settled,
} from "./helpers";

vi.mock("@/lib/server/llm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/llm")>();
  const { fakeChat } = await import("./helpers");
  return { ...real, chat: vi.fn(fakeChat) };
});

beforeEach(freshState);
afterEach(cleanUp);

// Waits until the model test double has received `n` calls in total.
async function modelCalls(n: number): Promise<void> {
  for (let i = 0; i < 200 && model.requests.length < n; i++) await new Promise((r) => setTimeout(r, 1));
  expect(model.requests.length).toBe(n);
}

describe("a step that ends on a run that is already failed", () => {
  it("classify keeps the failed status, the error and no candidates", async () => {
    const release = model.hold();
    const run = await createSample();
    await modelCalls(1);
    // The second server's startup sweep.
    expect(sweepRuns().failed).toBe(1);
    release();
    await settled();

    const after = await getRun(run.id);
    expect(after.status).toBe("failed");
    expect(after.progress).toBeNull();
    expect(after.candidates).toEqual([]);
    expect(after.error).toEqual({ code: "internal", message: RESTART_MESSAGE });
    expect(after.finishedAt).not.toBeNull();
    expect(after.events.at(-1)).toMatchObject({
      step: "classify",
      level: "warn",
      text: "The classify step ended after the run had stopped; its answer was not used",
    });
  });

  it("a queued step of a failed run does not call the model", async () => {
    const release = model.hold();
    const first = await createSample();
    await modelCalls(1);
    const second = await createSample();
    expect((await getRun(second.id)).progress).toMatchObject({ step: "classify", queuedBehind: 1 });
    expect(sweepRuns().failed).toBe(2);
    release();
    await settled();

    expect(model.requests).toHaveLength(1);
    for (const id of [first.id, second.id]) {
      const after = await getRun(id);
      expect(after.status).toBe("failed");
      expect(after.progress).toBeNull();
      expect(after.candidates).toEqual([]);
    }
  });

  it("draft keeps the failed status and no assumptions", async () => {
    const run = await createSample();
    await settled();
    const calls = model.requests.length;
    const release = model.hold();
    expect((await pick(run.id)).status).toBe(202);
    await modelCalls(calls + 1);
    expect(sweepRuns().failed).toBe(1);
    release();
    await settled();

    const after = await getRun(run.id);
    expect(after.status).toBe("failed");
    expect(after.progress).toBeNull();
    expect(after.assumptions).toEqual([]);
    expect(after.error?.message).toBe(RESTART_MESSAGE);
  });

  it("questions keep the failed status and no slide", async () => {
    const run = await runInReview();
    for (const key of ["segment_share", "price_per_month", "capture_share"]) {
      expect((await act(run.id, key, { action: "approve" })).status).toBe(200);
    }
    const calls = model.requests.length;
    const release = model.hold();
    expect((await finalize(run.id)).status).toBe(202);
    await modelCalls(calls + 1);
    expect(sweepRuns().failed).toBe(1);
    release();
    await settled();

    const after = await getRun(run.id);
    expect(after.status).toBe("failed");
    expect(after.progress).toBeNull();
    expect(after.result).toBeNull();
    expect(after.error?.message).toBe(RESTART_MESSAGE);
  });
});

describe("a rework that ends after its row has moved on", () => {
  it("does not overwrite a row the founder approved after a restart reset it", async () => {
    const run = await runInReview();
    const calls = model.requests.length;
    const release = model.hold();
    expect((await act(run.id, "segment_share", { action: "reject", reason: "Architects are a minority of 71.1" })).status).toBe(202);
    await modelCalls(calls + 1);
    // The sweep puts the reworking row back to pending, and the founder approves it.
    sweepRuns();
    expect((await act(run.id, "segment_share", { action: "approve" })).status).toBe(200);
    release();
    await settled();

    const after = await getRun(run.id);
    expect(after.status).toBe("review");
    expect(after.progress).toBeNull();
    expect(after.assumptions.find((a) => a.key === "segment_share")).toMatchObject({
      status: "approved",
      revision: 1,
      low: 25,
      base: 35,
      high: 45,
    });
    expect(after.events.at(-1)).toMatchObject({
      step: "rework",
      level: "warn",
      text: "The rework of segment share ended after the row had changed; its answer was not used",
    });
  });
});
