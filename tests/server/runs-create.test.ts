// POST /api/runs: validation, the 202 answer, step 1 in the background, and 429 busy.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/runs/route";
import { SAMPLE } from "@/lib/types";
import { RUN_KEYS, cleanUp, freshState, getRun, jsonRequest, model, settled } from "./helpers";

vi.mock("@/lib/server/llm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/llm")>();
  const { fakeChat } = await import("./helpers");
  return { ...real, chat: vi.fn(fakeChat) };
});

beforeEach(freshState);
afterEach(cleanUp);

const create = async (body: unknown) => {
  const res = await POST(jsonRequest("/api/runs", body));
  return { status: res.status, body: await res.json() };
};
const sample = { description: SAMPLE.description, country: SAMPLE.country, drill: true };

describe("POST /api/runs", () => {
  it("answers 202 with a classifying run in the contract shape", async () => {
    const { status, body } = await create(sample);
    expect(status).toBe(202);
    expect(Object.keys(body).sort()).toEqual(RUN_KEYS);
    expect(body).toMatchObject({
      id: expect.stringMatching(/^[a-z0-9]{10}$/),
      finishedAt: null,
      description: SAMPLE.description,
      country: "FR",
      countryLabel: "France",
      drill: true,
      status: "classifying",
      progress: { step: "classify", label: "Matching activity codes", attempt: 1, maxAttempts: 3, queuedBehind: 0 },
      candidates: [],
      candidatesOrigin: "agent",
      choice: null,
      counts: null,
      assumptions: [],
      market: null,
      result: null,
      calls: [],
      stats: { provider: "ollama", modelCalls: 0, promptTokens: 0, completionTokens: 0, modelSeconds: 0, handMinutes: null },
      error: null,
    });
    expect(body.shortlist.length).toBeGreaterThanOrEqual(3);
    expect(body.shortlist.length).toBeLessThanOrEqual(20);
    expect(body.shortlist[0]).toEqual({
      code: "M711",
      display: "71.1",
      label: "Architectural and engineering activities and related technical consultancy",
    });
    expect(body.events).toEqual([
      expect.objectContaining({ step: "classify", level: "info", text: expect.stringMatching(/^Shortlisted \d+ of 246 activity groups by keyword/) }),
    ]);
  });

  it("runs step 1 in the background and stops at gate 1 with the model's 3 picks", async () => {
    const { body } = await create(sample);
    await settled();
    const run = await getRun(body.id);
    expect(run.status).toBe("pick_activity");
    expect(run.progress).toBeNull();
    expect(run.candidatesOrigin).toBe("agent");
    expect(run.candidates.map((c) => [c.code, c.rank])).toEqual([
      ["M711", 1],
      ["M741", 2],
      [expect.any(String), 3],
    ]);
    expect(run.calls).toEqual([expect.objectContaining({ id: 1, step: "classify", attempt: 1, ok: true, drill: false })]);
    expect(run.stats).toMatchObject({ modelCalls: 1, promptTokens: 100, completionTokens: 40 });
    expect(run.events.at(-1)!.text).toBe("The agent picked 71.1, 74.1 and " + run.candidates[2].display);
  });

  it("shows the top keyword matches when the model fails 3 times", async () => {
    model.handlers.activity_picks = () => "not json";
    const { body } = await create(sample);
    await settled();
    const run = await getRun(body.id);
    expect(run.status).toBe("pick_activity");
    expect(run.candidatesOrigin).toBe("keyword");
    expect(run.candidates.map((c) => c.code)).toEqual(run.shortlist.slice(0, 3).map((g) => g.code));
    expect(run.calls.map((c) => c.ok)).toEqual([false, false, false]);
  });

  it("defaults drill to false", async () => {
    const { body } = await create({ description: SAMPLE.description, country: "DE" });
    expect(body).toMatchObject({ drill: false, country: "DE", countryLabel: "Germany" });
  });

  const invalid: Array<[string, unknown, string]> = [
    ["a 10-character description", { description: "Short text", country: "FR" }, "Describe the product in at least 20 characters"],
    ["a description over 1200 characters", { description: "a".repeat(1201), country: "FR" }, "Keep the description to 1200 characters or fewer"],
    ["country US", { description: SAMPLE.description, country: "US" }, "Pick a country from the list"],
    ["no country", { description: SAMPLE.description }, "Pick a country from the list"],
    ["drill as text", { ...sample, drill: "yes" }, "drill must be true or false"],
    ["a JSON array", [], "Send a JSON object with description and country"],
  ];
  for (const [name, body, message] of invalid) {
    it(`answers 400 for ${name}`, async () => {
      expect(await create(body)).toEqual({ status: 400, body: { error: { code: "invalid_input", message } } });
    });
  }

  it("answers 400 for a body that is not JSON", async () => {
    expect((await create("{not json")).status).toBe(400);
  });

  it("answers 429 busy when 3 model jobs are already waiting", async () => {
    const release = model.hold();
    const first = await create(sample); // its classify job runs and waits for the model
    expect(first.status).toBe(202);
    for (let i = 0; i < 3; i++) expect((await create(sample)).status).toBe(202);
    const busy = await create(sample);
    expect(busy).toEqual({
      status: 429,
      body: { error: { code: "busy", message: "3 runs are already waiting for the model. Try again in a minute." } },
    });
    release();
    await settled();
    expect((await getRun(first.body.id)).status).toBe("pick_activity");
  });

  it("reports how many jobs of other runs are ahead while a run waits", async () => {
    const release = model.hold();
    await create(sample);
    const second = await create(sample);
    const third = await create(sample);
    expect((await getRun(second.body.id)).progress!.queuedBehind).toBe(1);
    expect((await getRun(third.body.id)).progress!.queuedBehind).toBe(2);
    release();
  });
});
