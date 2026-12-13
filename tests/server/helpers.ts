// Shared test helpers: a model test double, Eurostat made unreachable, an empty
// database per test, and calls to the route handlers with a real Request.
import { vi } from "vitest";
import type { ModelReply, ModelRequest } from "@/lib/server/llm";
import { db } from "@/lib/server/db";
import { ASSUMPTION_META } from "@/lib/server/market";
import { settled } from "@/lib/server/queue";
import type { ActivityRequest, Assumption, AssumptionAction, AssumptionKey, Counts, Run } from "@/lib/types";
import { SAMPLE } from "@/lib/types";

// ---- Contract example data (ARCH.md GET /api/runs/:id) ----

export const DEMO_COUNTS: Counts = {
  group: { code: "M711", display: "71.1", label: "Architectural and engineering activities and related technical consultancy" },
  geo: "FR",
  geoLabel: "France",
  total: { band: "TOTAL", value: 95095, flag: null, flagLabel: null },
  bands: [
    { band: "10-19", value: 2836, flag: null, flagLabel: null },
    { band: "20-49", value: 1433, flag: null, flagLabel: null },
  ],
  bandsSum: 4269,
  withheldBands: [],
  source: {
    dataset: "sbs_sc_ovw",
    indicator: "ENT_NR",
    geo: "FR",
    nace: "M711",
    year: 2024,
    apiUrl:
      "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/sbs_sc_ovw?format=JSON&lang=EN&geo=FR&nace_r2=M711&indic_sbs=ENT_NR",
    browserUrl: "https://ec.europa.eu/eurostat/databrowser/view/sbs_sc_ovw/default/table?lang=en",
    updated: "2026-09-30T11:00:00+0200",
    origin: "live",
    snapshotDate: null,
  },
};

export function demoAssumptions(status: Assumption["status"] = "pending"): Assumption[] {
  return VALID_DRAFT.assumptions.map((r) => ({
    ...r,
    key: r.key as AssumptionKey,
    label: ASSUMPTION_META[r.key as AssumptionKey].label,
    unit: ASSUMPTION_META[r.key as AssumptionKey].unit,
    status,
    origin: "agent",
    revision: 1,
    rejections: [],
  }));
}

// The top-level keys of a Run in the contract examples, sorted.
export const RUN_KEYS = [
  "assumptions", "calls", "candidates", "candidatesOrigin", "choice", "country", "countryLabel", "counts",
  "createdAt", "description", "drill", "error", "events", "finishedAt", "id", "market", "progress", "result",
  "shortlist", "stats", "status",
];

// ---- Model test double ----

export const VALID_DRAFT = {
  assumptions: [
    {
      key: "segment_share",
      low: 25,
      base: 35,
      high: 45,
      reason: "The product is for architecture firms, and group 71.1 also holds engineering consultancies.",
      challenge: "How many firms in 71.1 are architecture practices rather than engineering firms?",
    },
    {
      key: "price_per_month",
      low: 39,
      base: 49,
      high: 69,
      reason: "The description gives 49 EUR per firm per month.",
      challenge: "Will a 20 person firm pay the same as a 10 person firm?",
    },
    {
      key: "capture_share",
      low: 2,
      base: 5,
      high: 10,
      reason: "A new tool with no sales team usually wins a small share in its first years.",
      challenge: "Which channel reaches these firms, and how many can it reach per month?",
    },
  ],
};

export const VALID_REWORK = {
  low: 10,
  base: 15,
  high: 20,
  reason: "The founder says architects are about 37 percent of group 71.1, so fewer of these firms fit.",
  challenge: "Do the small engineering consultancies in 71.1 also bill against fee stages?",
};

export function validQuestions(widest: string) {
  return {
    questions: [
      {
        question: "Which channel gets you in front of small architecture practices, and what does each signed firm cost?",
        target: widest,
        why: "This assumption moves SOM more than any other.",
      },
      {
        question: "How many firms in group 71.1 are architecture practices rather than engineering consultancies?",
        target: "segment_share",
        why: "Eurostat gives size bands only for the whole group.",
      },
      {
        question: "The counts are for 2024. Has the number of small practices changed since then?",
        target: "data",
        why: "The latest year with data is 2024.",
      },
    ],
  };
}

type Handler = (req: ModelRequest) => string | Promise<string>;

// The answer each step's schema name gets by default: a valid answer.
const defaults: Record<string, Handler> = {
  activity_picks: (req) => {
    const codes = (req.schema as { properties: { picks: { items: { properties: { code: { enum: string[] } } } } } })
      .properties.picks.items.properties.code.enum;
    const order = ["M711", "M741", "F411", ...codes].filter((c, i, all) => codes.includes(c) && all.indexOf(c) === i);
    return JSON.stringify({
      picks: order.slice(0, 3).map((code) => ({
        code,
        reason: "Firms in this group track hours against client projects and would buy the product.",
      })),
    });
  },
  assumptions: () => JSON.stringify(VALID_DRAFT),
  reworked_assumption: () => JSON.stringify(VALID_REWORK),
  investor_questions: (req) => {
    const all = req.messages.map((m) => m.content).join("\n");
    const widest = /must target (\w+)/.exec(all)?.[1] ?? "capture_share";
    return JSON.stringify(validQuestions(widest));
  },
};

export const model = {
  // Per schema name: a function that gives the answer text, or throws to fail the call.
  handlers: {} as Record<string, Handler>,
  requests: [] as ModelRequest[],
  gate: null as Promise<void> | null, // while set, every call waits for it
  release: null as (() => void) | null,
  reset() {
    this.release?.();
    this.handlers = {};
    this.requests = [];
  },
  // Holds every model call until the returned function is called.
  hold(): () => void {
    let open!: () => void;
    this.gate = new Promise<void>((r) => (open = r));
    this.release = () => {
      this.gate = null;
      this.release = null;
      open();
    };
    return this.release;
  },
};

export async function fakeChat(req: ModelRequest): Promise<ModelReply> {
  model.requests.push(req);
  if (model.gate) await model.gate;
  const handler = model.handlers[req.schemaName] ?? defaults[req.schemaName];
  if (!handler) throw new Error(`no test answer for ${req.schemaName}`);
  const content = await handler(req);
  return { content, promptTokens: 100, completionTokens: 40, ms: 12, provider: "ollama", model: "test-model" };
}

// ---- Environment ----

// Eurostat refuses every request, so the counts come from the bundled snapshot and no
// test depends on the network.
export function eurostatUnreachable(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("fetch failed");
    }),
  );
}

// The setup every route test file runs around each test.
export async function cleanUp(): Promise<void> {
  model.reset();
  await settled();
  vi.unstubAllGlobals();
}

export function freshState(): void {
  resetDb();
  model.reset();
  eurostatUnreachable();
}

export function resetDb(): void {
  const conn = db();
  for (const table of ["runs", "model_calls", "events", "eurostat_cache"]) conn.exec(`DELETE FROM ${table}`);
}

// ---- Route calls ----

const BASE = "http://127.0.0.1:3000";

export function jsonRequest(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Request {
  return new Request(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

export function params<T extends Record<string, string>>(p: T): { params: Promise<T> } {
  return { params: Promise.resolve(p) };
}

export async function read(res: Response): Promise<{ status: number; body: Run & { error: Run["error"] } }> {
  return { status: res.status, body: await res.json() };
}

export { settled };

// Drives a run through the routes to the state a test needs.
export async function createSample(drill = false): Promise<Run> {
  const { POST } = await import("@/app/api/runs/route");
  const res = await POST(jsonRequest("/api/runs", { description: SAMPLE.description, country: SAMPLE.country, drill }));
  return (await res.json()) as Run;
}

export async function getRun(id: string): Promise<Run> {
  const { GET } = await import("@/app/api/runs/[id]/route");
  return (await (await GET(jsonRequest(`/api/runs/${id}`), params({ id }))).json()) as Run;
}

export const DEMO_CHOICE: ActivityRequest = { nace: "M711", bands: ["10-19", "20-49"] };

export async function pick(id: string, body: unknown = DEMO_CHOICE): Promise<Response> {
  const { POST } = await import("@/app/api/runs/[id]/activity/route");
  return POST(jsonRequest(`/api/runs/${id}/activity`, body), params({ id }));
}

export async function act(id: string, key: AssumptionKey | string, body: AssumptionAction | unknown): Promise<Response> {
  const { POST } = await import("@/app/api/runs/[id]/assumptions/[key]/route");
  return POST(jsonRequest(`/api/runs/${id}/assumptions/${key}`, body), params({ id, key }));
}

export async function finalize(id: string): Promise<Response> {
  const { POST } = await import("@/app/api/runs/[id]/finalize/route");
  return POST(jsonRequest(`/api/runs/${id}/finalize`, {}), params({ id }));
}

// A run at gate 2 (status review) with the drafted rows, after every job has ended.
export async function runInReview(drill = false): Promise<Run> {
  const run = await createSample(drill);
  await settled();
  await pick(run.id);
  await settled();
  return getRun(run.id);
}
