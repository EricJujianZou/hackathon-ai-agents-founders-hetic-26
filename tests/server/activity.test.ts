// POST /api/runs/:id/activity (gate 1): validation, state, fetch and draft in the background.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE } from "@/lib/types";
import { cleanUp, createSample, freshState, getRun, model, pick, settled } from "./helpers";

vi.mock("@/lib/server/llm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/llm")>();
  const { fakeChat } = await import("./helpers");
  return { ...real, chat: vi.fn(fakeChat) };
});

beforeEach(freshState);
afterEach(cleanUp);

async function atGate1() {
  const run = await createSample();
  await settled();
  return run.id;
}

const body = async (res: Response) => ({ status: res.status, body: await res.json() });

describe("POST /api/runs/:id/activity", () => {
  it("answers 202 with status fetching and the choice, before any number is fetched", async () => {
    const id = await atGate1();
    const { status, body: run } = await body(await pick(id));
    expect(status).toBe(202);
    expect(run).toMatchObject({
      id,
      status: "fetching",
      progress: { step: "fetch", label: "Fetching Eurostat counts", attempt: 1, maxAttempts: 1 },
      choice: { nace: "M711", bands: ["10-19", "20-49"] },
      counts: null,
      assumptions: [],
    });
  });

  it("fetches the counts from the snapshot when Eurostat refuses, then drafts the rows", async () => {
    const id = await atGate1();
    await pick(id);
    await settled();
    const run = await getRun(id);
    expect(run.status).toBe("review");
    expect(run.counts!.source.origin).toBe("snapshot");
    expect(run.counts!.bandsSum).toBe(4269);
    expect(run.assumptions.map((a) => a.base)).toEqual([35, 49, 5]);
    expect(run.market!.som.base).toBe(43928);
    // The draft prompt carries the counts the model must not change.
    const draftPrompt = model.requests.find((r) => r.schemaName === "assumptions")!.messages.map((m) => m.content).join("\n");
    expect(draftPrompt).toContain("95,095");
    expect(draftPrompt).toContain(SAMPLE.description);
  });

  it("uses the live Eurostat answer when it comes", async () => {
    const fixture = JSON.parse(readFileSync(join(__dirname, "fixtures", "eurostat-FR-M711.json"), "utf8"));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(fixture)));
    const id = await atGate1();
    await pick(id);
    await settled();
    const run = await getRun(id);
    expect(run.counts!.source).toMatchObject({ origin: "live", snapshotDate: null, year: 2024 });
  });

  it("gives three empty rows when the draft fails 3 times", async () => {
    model.handlers.assumptions = () => '{"assumptions": []}';
    const id = await atGate1();
    await pick(id);
    await settled();
    const run = await getRun(id);
    expect(run.status).toBe("review");
    expect(run.assumptions.map((a) => [a.low, a.origin])).toEqual([
      [null, "none"],
      [null, "none"],
      [null, "none"],
    ]);
    expect(run.market).toBeNull();
    expect(run.events.at(-1)!.text).toBe("The agent could not draft the assumptions in 3 attempts. Fill each row with Edit.");
  });

  it("goes back to gate 1 with a message when the group has no count for the country", async () => {
    // Eurostat answers with a dataset that has no cell for the picked group.
    const fixture = JSON.parse(readFileSync(join(__dirname, "fixtures", "eurostat-FR-M711.json"), "utf8"));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(fixture)));
    const id = await atGate1();
    expect((await pick(id, { nace: "M741", bands: ["10-19"] })).status).toBe(202);
    await settled();
    const run = await getRun(id);
    expect(run).toMatchObject({ status: "pick_activity", progress: null, choice: null, counts: null });
    expect(run.events.at(-1)!.level).toBe("error");
    // The founder can pick again.
    expect((await pick(id)).status).toBe(202);
  });

  it("answers 409 while step 1 still runs", async () => {
    const release = model.hold();
    const run = await createSample();
    expect(await body(await pick(run.id))).toEqual({
      status: 409,
      body: { error: { code: "wrong_state", message: "The run is not waiting for an activity pick" } },
    });
    release();
  });

  it("answers 409 when the activity was already picked", async () => {
    const id = await atGate1();
    await pick(id);
    await settled();
    expect((await pick(id)).status).toBe(409);
  });

  const invalid: Array<[string, unknown, string]> = [
    ["no band", { nace: "M711", bands: [] }, "Pick at least one size band"],
    ["no bands field", { nace: "M711" }, "Pick at least one size band"],
    ["an unknown group", { nace: "M999", bands: ["10-19"] }, "Unknown activity group M999"],
    ["no group", { bands: ["10-19"] }, "Pick an activity group"],
    ["an unknown band", { nace: "M711", bands: ["10-19", "5-9"] }, "Unknown size band 5-9"],
    ["the TOTAL band", { nace: "M711", bands: ["TOTAL"] }, "Unknown size band TOTAL"],
  ];
  for (const [name, request, message] of invalid) {
    it(`answers 400 for ${name}`, async () => {
      const id = await atGate1();
      expect(await body(await pick(id, request))).toEqual({ status: 400, body: { error: { code: "invalid_input", message } } });
    });
  }

  it("answers 404 for an unknown run", async () => {
    expect(await body(await pick("nosuchrun1"))).toEqual({
      status: 404,
      body: { error: { code: "not_found", message: "No run with id nosuchrun1" } },
    });
  });
});
