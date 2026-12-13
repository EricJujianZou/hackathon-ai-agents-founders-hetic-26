// POST /api/runs/:id/assumptions/:key (gate 2): approve, edit, reject and rework.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Run } from "@/lib/types";
import { act, cleanUp, createSample, freshState, getRun, model, runInReview, settled } from "./helpers";

vi.mock("@/lib/server/llm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/llm")>();
  const { fakeChat } = await import("./helpers");
  return { ...real, chat: vi.fn(fakeChat) };
});

beforeEach(freshState);
afterEach(cleanUp);

const REASON = "71.1 also counts engineering consultancies, architects are about 37 percent of it";
const body = async (res: Response) => ({ status: res.status, body: await res.json() });
const row = (run: Pick<Run, "assumptions">, key: string) => run.assumptions.find((a) => a.key === key)!;

describe("POST /api/runs/:id/assumptions/:key", () => {
  it("approve answers 200 and marks the row approved", async () => {
    const run = await runInReview();
    const { status, body: after } = await body(await act(run.id, "capture_share", { action: "approve" }));
    expect(status).toBe(200);
    expect(row(after, "capture_share")).toMatchObject({ status: "approved", origin: "agent", revision: 1 });
    expect(after.market.allApproved).toBe(false);
    expect(after.events.at(-1).text).toBe("Founder approved capture share");
  });

  it("edit answers 200, stores the founder's values, approves the row and recomputes the market", async () => {
    const run = await runInReview();
    const { status, body: after } = await body(
      await act(run.id, "price_per_month", { action: "edit", low: 49, base: 59, high: 79, note: "Firms of 20 to 49 people pay the higher plan" }),
    );
    expect(status).toBe(200);
    expect(row(after, "price_per_month")).toMatchObject({
      low: 49,
      base: 59,
      high: 79,
      reason: "Firms of 20 to 49 people pay the higher plan",
      status: "approved",
      origin: "founder",
      revision: 2,
    });
    // SAM base = 4,269 x 35% x 59 x 12
    expect(after.market.sam.base).toBe(Math.round(4269 * 0.35 * 59 * 12));
    expect(after.market.formula.sam).toBe("4,269 firms x 35% x 59 EUR x 12 = 1,057,858 EUR");
  });

  it("edit fills a row the model could not draft, so it can be approved", async () => {
    model.handlers.assumptions = () => "{}";
    const run = await runInReview();
    expect(row(run, "segment_share").low).toBeNull();
    expect((await act(run.id, "segment_share", { action: "approve" })).status).toBe(409);
    const { status, body: after } = await body(await act(run.id, "segment_share", { action: "edit", low: 20, base: 30, high: 40 }));
    expect(status).toBe(200);
    expect(row(after, "segment_share")).toMatchObject({ base: 30, status: "approved", origin: "founder", reason: null });
  });

  it("reject answers 202 with the row reworking, then the rework gives revision 2 as pending", async () => {
    const run = await runInReview();
    const { status, body: during } = await body(await act(run.id, "segment_share", { action: "reject", reason: REASON }));
    expect(status).toBe(202);
    expect(during.status).toBe("review");
    expect(during.progress).toMatchObject({ step: "rework", label: "Reworking segment share", maxAttempts: 3 });
    expect(row(during, "segment_share")).toMatchObject({
      low: 25,
      base: 35,
      high: 45,
      status: "reworking",
      revision: 1,
      rejections: [{ reason: REASON, at: expect.any(String) }],
    });
    await settled();
    const after = await getRun(run.id);
    expect(after.progress).toBeNull();
    expect(row(after, "segment_share")).toMatchObject({ low: 10, base: 15, high: 20, status: "pending", origin: "agent", revision: 2 });
    expect(row(after, "segment_share").rejections).toHaveLength(1);
    // The rework prompt carries the old values and the founder's reason.
    const prompt = model.requests.find((r) => r.schemaName === "reworked_assumption")!.messages.map((m) => m.content).join("\n");
    expect(prompt).toContain(REASON);
    expect(prompt).toContain("35");
    expect(after.events.at(-1)!.text).toBe("The agent reworked segment share from 25, 35, 45 to 10, 15, 20 (low, base, high)");
  });

  it("keeps the old values as pending when the rework fails 3 times", async () => {
    model.handlers.reworked_assumption = () => "no";
    const run = await runInReview();
    await act(run.id, "segment_share", { action: "reject", reason: REASON });
    await settled();
    const after = await getRun(run.id);
    expect(row(after, "segment_share")).toMatchObject({ base: 35, status: "pending", revision: 1 });
    expect(after.events.at(-1)!.text).toBe("The agent could not rework this row. Edit it yourself or approve it.");
  });

  it("answers 409 on a row that is being reworked, and lets the founder act on the other rows", async () => {
    const run = await runInReview();
    const release = model.hold();
    await act(run.id, "segment_share", { action: "reject", reason: REASON });
    expect(await body(await act(run.id, "segment_share", { action: "approve" }))).toEqual({
      status: 409,
      body: { error: { code: "wrong_state", message: "This assumption is being reworked" } },
    });
    expect((await act(run.id, "capture_share", { action: "approve" })).status).toBe(200);
    release();
    await settled();
    expect((await act(run.id, "segment_share", { action: "approve" })).status).toBe(200);
  });

  it("answers 409 when the run is not in review", async () => {
    const release = model.hold();
    const run = await createSample();
    expect(await body(await act(run.id, "segment_share", { action: "approve" }))).toEqual({
      status: 409,
      body: { error: { code: "wrong_state", message: "The run is not in review" } },
    });
    release();
  });

  const invalid: Array<[string, string, unknown, string]> = [
    ["a 3-character reason", "segment_share", { action: "reject", reason: "bad" }, "Give a reason of 5 to 300 characters"],
    ["a reason over 300 characters", "segment_share", { action: "reject", reason: "x".repeat(301) }, "Give a reason of 5 to 300 characters"],
    ["low above base", "segment_share", { action: "edit", low: 40, base: 30, high: 50 }, "Low must not be above base, and base must not be above high"],
    ["base above high", "price_per_month", { action: "edit", low: 40, base: 60, high: 50 }, "Low must not be above base, and base must not be above high"],
    ["a percent of 120", "capture_share", { action: "edit", low: 5, base: 10, high: 120 }, "Percents must be from 0 to 100"],
    ["a price of 0", "price_per_month", { action: "edit", low: 0, base: 49, high: 69 }, "The price must be from 1 to 100000 EUR"],
    ["a value given as text", "price_per_month", { action: "edit", low: "39", base: 49, high: 69 }, "Low, base and high must be numbers"],
    ["an unknown action", "segment_share", { action: "delete" }, "Action must be approve, edit or reject"],
    ["an unknown key", "churn_rate", { action: "approve" }, "Unknown assumption churn_rate"],
  ];
  for (const [name, key, request, message] of invalid) {
    it(`answers 400 for ${name}`, async () => {
      const run = await runInReview();
      expect(await body(await act(run.id, key, request))).toEqual({ status: 400, body: { error: { code: "invalid_input", message } } });
    });
  }

  it("answers 404 for an unknown run", async () => {
    expect((await act("nosuchrun1", "segment_share", { action: "approve" })).status).toBe(404);
  });
});
