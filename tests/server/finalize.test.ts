// POST /api/runs/:id/finalize: refused until every row is approved, then the investor
// questions and the slide Markdown.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanUp, createSample, finalize, freshState, getRun, model, runInReview, settled } from "./helpers";

vi.mock("@/lib/server/llm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/llm")>();
  const { fakeChat } = await import("./helpers");
  return { ...real, chat: vi.fn(fakeChat) };
});

beforeEach(freshState);
afterEach(cleanUp);

const body = async (res: Response) => ({ status: res.status, body: await res.json() });

async function allApproved() {
  const run = await runInReview();
  for (const key of ["segment_share", "price_per_month", "capture_share"]) {
    await act(run.id, key, { action: "approve" });
  }
  return run.id;
}

describe("POST /api/runs/:id/finalize", () => {
  it("answers 409 unapproved with the keys still waiting", async () => {
    const run = await runInReview();
    await act(run.id, "price_per_month", { action: "approve" });
    expect(await body(await finalize(run.id))).toEqual({
      status: 409,
      body: { error: { code: "unapproved", message: "Approve or edit every assumption first", keys: ["segment_share", "capture_share"] } },
    });
  });

  it("answers 202 finalizing, then done with the questions, the sources and the Markdown", async () => {
    const id = await allApproved();
    const { status, body: during } = await body(await finalize(id));
    expect(status).toBe(202);
    expect(during).toMatchObject({
      status: "finalizing",
      progress: { step: "questions", label: "Writing investor questions", maxAttempts: 3 },
      result: null,
    });
    await settled();
    const run = await getRun(id);
    expect(run.status).toBe("done");
    expect(run.progress).toBeNull();
    expect(run.finishedAt).toBe(run.result!.finalizedAt);
    expect(run.result!.questionsMissing).toBe(false);
    expect(run.result!.questions.map((q) => q.target)).toEqual(["capture_share", "segment_share", "data"]);
    expect(run.result!.sources).toEqual([
      {
        // The tests run with Eurostat unreachable, so the label names the snapshot.
        label: "Eurostat sbs_sc_ovw, ENT_NR, FR, 71.1, 2024 (bundled snapshot of 2026-12-13)",
        url: "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/sbs_sc_ovw?format=JSON&lang=EN&geo=FR&nace_r2=M711&indic_sbs=ENT_NR",
      },
      { label: "Eurostat data browser: sbs_sc_ovw", url: "https://ec.europa.eu/eurostat/databrowser/view/sbs_sc_ovw/default/table?lang=en" },
    ]);
    const md = run.result!.markdown;
    expect(md).toContain("19,570,551");
    expect(md).toContain("878,560");
    expect(md).toContain("43,928");
    expect(md).toContain("Eurostat sbs_sc_ovw");
    expect(md).toContain("The assumption that moves SOM most: share of SAM won in 3 years");
    expect(md).toContain("Which channel gets you in front of small architecture practices");
    // The questions prompt names the widest bar.
    const prompt = model.requests.find((r) => r.schemaName === "investor_questions")!.messages.map((m) => m.content).join("\n");
    expect(prompt).toContain("At least one question must target capture_share");
    expect(run.stats.modelCalls).toBe(3);
  });

  it("builds the slide and says the questions are missing when the model fails 3 times", async () => {
    model.handlers.investor_questions = () => "{}";
    const id = await allApproved();
    await finalize(id);
    await settled();
    const run = await getRun(id);
    expect(run.status).toBe("done");
    expect(run.result).toMatchObject({ questions: [], questionsMissing: true });
    expect(run.result!.markdown).toContain("43,928");
  });

  it("answers 409 wrong_state before review and after done", async () => {
    const release = model.hold();
    const early = await createSample();
    expect(await body(await finalize(early.id))).toEqual({
      status: 409,
      body: { error: { code: "wrong_state", message: "The run is not in review" } },
    });
    release();
    await settled();
    const id = await allApproved();
    await finalize(id);
    await settled();
    expect((await finalize(id)).status).toBe(409);
  });

  it("answers 404 for an unknown run", async () => {
    expect((await finalize("nosuchrun1")).status).toBe(404);
  });
});
