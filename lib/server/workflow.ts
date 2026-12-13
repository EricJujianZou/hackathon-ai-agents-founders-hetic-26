// The run workflow: five steps and two founder gates.
//   1 classify (model)  -> gate 1: the founder picks the group and bands
//   2 fetch (Eurostat)  -> 3 draft (model) -> gate 2: approve, edit or reject each row
//   rework (model) on each reject           -> 5 questions (model) after finalize
// Action endpoints answer at once; the steps run as background jobs and the frontend
// polls GET /api/runs/:id until progress is null.
import type {
  Assumption,
  AssumptionKey,
  Progress,
  Run,
  RunStatus,
  SizeBand,
  StepName,
} from "@/lib/types";
import { COUNTRIES, SIZE_BANDS } from "@/lib/types";
import { type AttemptRecord, MAX_ATTEMPTS, type StepContext } from "./attempts";
import { getCounts } from "./eurostat";
import { ApiFailure, isObject } from "./http";
import { chat } from "./llm";
import { ASSUMPTION_KEYS, ASSUMPTION_META, computeMarket } from "./market";
import { allGroups, findGroup, shortlistDetail } from "./nace";
import { background, enqueue, waitingCount } from "./queue";
import { type StoredRun, addCall, addEvent, getStored, insertRun, newRunId, toRun, updateRun } from "./runs";
import { slideMarkdown, slideSources } from "./slide";
import { classify } from "./steps/classify";
import { draft } from "./steps/draft";
import { questions } from "./steps/questions";
import { REWORK_FAILED_TEXT, rework } from "./steps/rework";
import { bandLabel } from "./steps/shared";

export const MAX_WAITING_JOBS = 3;

const LABELS: Record<Exclude<StepName, "rework">, string> = {
  classify: "Matching activity codes",
  fetch: "Fetching Eurostat counts",
  draft: "Drafting assumptions",
  questions: "Writing investor questions",
};

function progress(step: StepName, key?: AssumptionKey): Progress {
  return {
    step,
    label: step === "rework" ? `Reworking ${ASSUMPTION_META[key!].short}` : LABELS[step],
    attempt: 1,
    maxAttempts: step === "fetch" ? 1 : MAX_ATTEMPTS,
    startedAt: new Date().toISOString(),
    queuedBehind: 0,
  };
}

function listText(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function failText(rec: AttemptRecord): string {
  const next = rec.attempt < MAX_ATTEMPTS ? "retrying with the error" : "no attempts left";
  const err = rec.error ?? "";
  if (err.startsWith("drill:")) {
    return `Attempt ${rec.attempt} was cut in half on purpose (drill) and failed the check; ${next}`;
  }
  if (err.startsWith("schema:") || err.startsWith("check:")) {
    return `Attempt ${rec.attempt} failed the check; ${next}`;
  }
  return `Attempt ${rec.attempt} got no answer (${err}); ${rec.attempt < MAX_ATTEMPTS ? "retrying" : "no attempts left"}`;
}

function stepContext(runId: string, step: StepName): StepContext {
  return {
    model: chat,
    onAttempt: (attempt) =>
      updateRun(runId, (r) => {
        if (r.progress && r.progress.step === step) r.progress.attempt = attempt;
      }),
    onRecord: (rec) => {
      addCall(runId, rec);
      if (!rec.ok) addEvent(runId, { step, level: "warn", text: failText(rec) });
    },
  };
}

type MainStep = Exclude<StepName, "rework">;

// The status a run has while each main step runs.
const STEP_STATUS: Record<MainStep, RunStatus> = {
  classify: "classifying",
  fetch: "fetching",
  draft: "drafting",
  questions: "finalizing",
};

// A step's result is applied only while the run is still in that step. Another
// server process on the same database (its startup sweep) can fail a run while a
// model call is still running here, and a late result must not bring it back.
// Returns the run when the change was applied, or null when the run had moved on.
function inStep(id: string, step: MainStep, change: (run: StoredRun) => void): StoredRun | null {
  let applied = false;
  const run = updateRun(id, (r) => {
    if (r.status !== STEP_STATUS[step]) return;
    change(r);
    applied = true;
  });
  return applied ? run : null;
}

// Applies a step's result, or logs that it was dropped because the run had moved on.
function finishStep(id: string, step: MainStep, change: (run: StoredRun) => void): boolean {
  if (inStep(id, step, change)) return true;
  addEvent(id, {
    step,
    level: "warn",
    text: `The ${step} step ended after the run had stopped; its answer was not used`,
  });
  return false;
}

// Runs a step job; an unexpected error fails the run with a message instead of
// leaving it spinning. A run that has already left the step keeps its state.
async function guarded(runId: string, step: MainStep, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    const message = `The ${step} step stopped with an error: ${(err as Error)?.message ?? String(err)}`;
    console.error(`run ${runId}:`, err);
    if (!getStored(runId)) return;
    inStep(runId, step, (r) => {
      r.status = "failed";
      r.progress = null;
      r.finishedAt = new Date().toISOString();
      r.error = { code: "internal", message };
    });
    addEvent(runId, { step, level: "error", text: message });
  }
}

function mustGet(id: string): StoredRun {
  const run = getStored(id);
  if (!run) throw new ApiFailure(404, "not_found", `No run with id ${id}`);
  return run;
}

// ---- POST /api/runs ----

export function createRun(body: unknown): Run {
  if (!isObject(body)) throw new ApiFailure(400, "invalid_input", "Send a JSON object with description and country");
  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (description.length < 20) {
    throw new ApiFailure(400, "invalid_input", "Describe the product in at least 20 characters");
  }
  if (description.length > 1200) {
    throw new ApiFailure(400, "invalid_input", "Keep the description to 1200 characters or fewer");
  }
  const country = typeof body.country === "string" ? body.country : "";
  if (!COUNTRIES.some((c) => c.code === country)) {
    throw new ApiFailure(400, "invalid_input", "Pick a country from the list");
  }
  if (body.drill !== undefined && typeof body.drill !== "boolean") {
    throw new ApiFailure(400, "invalid_input", "drill must be true or false");
  }
  if (waitingCount() >= MAX_WAITING_JOBS) {
    throw new ApiFailure(
      429,
      "busy",
      `${MAX_WAITING_JOBS} runs are already waiting for the model. Try again in a minute.`,
    );
  }

  const { groups: shortlist, matched } = shortlistDetail(description);
  const now = new Date().toISOString();
  const run: StoredRun = {
    id: newRunId(),
    createdAt: now,
    finishedAt: null,
    description,
    country,
    drill: body.drill === true,
    status: "classifying",
    progress: progress("classify"),
    shortlist,
    candidates: [],
    candidatesOrigin: "agent",
    choice: null,
    counts: null,
    assumptions: [],
    result: null,
    error: null,
  };
  insertRun(run);
  const extra = shortlist.length - matched;
  addEvent(run.id, {
    step: "classify",
    level: shortlist.length < 3 ? "warn" : "info",
    text:
      `Shortlisted ${matched} of ${allGroups().length} activity groups by keyword` +
      (extra > 0 ? ` and ${extra} more from the same section` : ""),
  });
  enqueue({ runId: run.id, step: "classify", run: () => classifyJob(run.id) });
  return toRun(getStored(run.id)!);
}

async function classifyJob(id: string): Promise<void> {
  await guarded(id, "classify", async () => {
    const run = inStep(id, "classify", (r) => {
      r.progress = progress("classify");
    });
    if (!run) return; // failed while the job waited in the queue
    const res = await classify({ description: run.description, shortlist: run.shortlist }, stepContext(id, "classify"));
    const applied = finishStep(id, "classify", (r) => {
      r.candidates = res.candidates;
      r.candidatesOrigin = res.origin;
      r.status = "pick_activity";
      r.progress = null;
    });
    if (!applied) return;
    const picked = listText(res.candidates.map((c) => c.display));
    if (res.origin === "agent") {
      addEvent(id, { step: "classify", level: "info", text: `The agent picked ${picked}` });
    } else if (res.records.length === 0) {
      addEvent(id, {
        step: "classify",
        level: "warn",
        text: `Only ${run.shortlist.length} activity groups matched the description by keyword; search the list for your own pick`,
      });
    } else {
      addEvent(id, {
        step: "classify",
        level: "warn",
        text: `The model did not pass the check in ${MAX_ATTEMPTS} attempts; showing the top keyword matches`,
      });
    }
  });
}

// ---- POST /api/runs/:id/activity (gate 1) ----

export function pickActivity(id: string, body: unknown): Run {
  const run = mustGet(id);
  if (!isObject(body)) throw new ApiFailure(400, "invalid_input", "Send a JSON object with nace and bands");
  const nace = typeof body.nace === "string" ? body.nace : "";
  if (!findGroup(nace)) {
    throw new ApiFailure(400, "invalid_input", nace ? `Unknown activity group ${nace}` : "Pick an activity group");
  }
  if (!Array.isArray(body.bands) || body.bands.length === 0) {
    throw new ApiFailure(400, "invalid_input", "Pick at least one size band");
  }
  const known = SIZE_BANDS.map((b) => b.code as string);
  for (const b of body.bands) {
    if (typeof b !== "string" || !known.includes(b)) {
      throw new ApiFailure(400, "invalid_input", `Unknown size band ${String(b)}`);
    }
  }
  if (run.status !== "pick_activity") {
    throw new ApiFailure(409, "wrong_state", "The run is not waiting for an activity pick");
  }
  const bands = SIZE_BANDS.map((b) => b.code).filter((b) => (body.bands as string[]).includes(b)) as SizeBand[];
  updateRun(id, (r) => {
    r.choice = { nace, bands };
    r.status = "fetching";
    r.progress = progress("fetch");
    r.counts = null;
    r.assumptions = [];
  });
  addEvent(id, {
    step: "gate1",
    level: "info",
    text: `Founder picked ${findGroup(nace)!.display} with bands ${listText(bands.map(bandLabel))}`,
  });
  background(() => fetchJob(id));
  return toRun(getStored(id)!);
}

async function fetchJob(id: string): Promise<void> {
  await guarded(id, "fetch", async () => {
    const run = getStored(id)!;
    if (run.status !== "fetching") return;
    const choice = run.choice!;
    const outcome = await getCounts(run.country, choice.nace, choice.bands);
    if (!outcome.counts) {
      // Back to gate 1 so the founder can pick a group Eurostat has numbers for.
      const applied = finishStep(id, "fetch", (r) => {
        r.status = "pick_activity";
        r.progress = null;
        r.choice = null;
      });
      if (applied) addEvent(id, { step: "fetch", ...outcome.event });
      return;
    }
    const applied = finishStep(id, "fetch", (r) => {
      r.counts = outcome.counts;
      r.status = "drafting";
      r.progress = progress("draft");
    });
    if (!applied) return;
    addEvent(id, { step: "fetch", ...outcome.event });
    enqueue({ runId: id, step: "draft", run: () => draftJob(id) });
  });
}

async function draftJob(id: string): Promise<void> {
  await guarded(id, "draft", async () => {
    const run = inStep(id, "draft", (r) => {
      r.progress = progress("draft");
    });
    if (!run) return; // failed while the job waited in the queue
    const res = await draft(
      { description: run.description, counts: run.counts!, drill: run.drill },
      stepContext(id, "draft"),
    );
    const applied = finishStep(id, "draft", (r) => {
      r.assumptions = res.assumptions;
      r.status = "review";
      r.progress = null;
    });
    if (!applied) return;
    addEvent(
      id,
      res.origin === "agent"
        ? { step: "draft", level: "info", text: "The agent drafted the three assumptions; review each one" }
        : {
            step: "draft",
            level: "warn",
            text: `The agent could not draft the assumptions in ${MAX_ATTEMPTS} attempts. Fill each row with Edit.`,
          },
    );
  });
}

// ---- POST /api/runs/:id/assumptions/:key (gate 2) ----

type Action =
  | { action: "approve" }
  | { action: "edit"; low: number; base: number; high: number; note: string | null }
  | { action: "reject"; reason: string };

function parseAction(key: AssumptionKey, body: unknown): Action {
  if (!isObject(body) || !["approve", "edit", "reject"].includes(body.action as string)) {
    throw new ApiFailure(400, "invalid_input", "Action must be approve, edit or reject");
  }
  if (body.action === "approve") return { action: "approve" };
  if (body.action === "reject") {
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length < 5 || reason.length > 300) {
      throw new ApiFailure(400, "invalid_input", "Give a reason of 5 to 300 characters");
    }
    return { action: "reject", reason };
  }
  const { low, base, high } = body;
  if (![low, base, high].every((v) => typeof v === "number" && Number.isFinite(v))) {
    throw new ApiFailure(400, "invalid_input", "Low, base and high must be numbers");
  }
  const [l, b, h] = [low, base, high] as number[];
  if (ASSUMPTION_META[key].unit === "percent") {
    if ([l, b, h].some((v) => v < 0 || v > 100)) {
      throw new ApiFailure(400, "invalid_input", "Percents must be from 0 to 100");
    }
  } else if ([l, b, h].some((v) => v < 1 || v > 100_000)) {
    throw new ApiFailure(400, "invalid_input", "The price must be from 1 to 100000 EUR");
  }
  if (l > b || b > h) {
    throw new ApiFailure(400, "invalid_input", "Low must not be above base, and base must not be above high");
  }
  let note: string | null = null;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== "string") throw new ApiFailure(400, "invalid_input", "The note must be text");
    note = body.note.trim() || null;
    if (note && note.length > 300) {
      throw new ApiFailure(400, "invalid_input", "Keep the note to 300 characters or fewer");
    }
  }
  return { action: "edit", low: l, base: b, high: h, note };
}

function valuesText(a: Pick<Assumption, "low" | "base" | "high">): string {
  return a.low === null ? "no values" : `${a.low}, ${a.base}, ${a.high}`;
}

export function actOnAssumption(id: string, keyParam: string, body: unknown): { status: 200 | 202; run: Run } {
  const run = mustGet(id);
  if (!ASSUMPTION_KEYS.includes(keyParam as AssumptionKey)) {
    throw new ApiFailure(400, "invalid_input", `Unknown assumption ${keyParam}`);
  }
  const key = keyParam as AssumptionKey;
  const action = parseAction(key, body);
  if (run.status !== "review") throw new ApiFailure(409, "wrong_state", "The run is not in review");
  const row = run.assumptions.find((a) => a.key === key);
  if (!row) throw new ApiFailure(409, "wrong_state", "The assumptions are not drafted yet");
  if (row.status === "reworking") throw new ApiFailure(409, "wrong_state", "This assumption is being reworked");
  const short = ASSUMPTION_META[key].short;

  if (action.action === "approve") {
    if (row.low === null) {
      throw new ApiFailure(409, "wrong_state", "This assumption has no values yet. Edit it to set them.");
    }
    updateRun(id, (r) => {
      r.assumptions = r.assumptions.map((a) => (a.key === key ? { ...a, status: "approved" } : a));
    });
    addEvent(id, { step: "gate2", level: "info", text: `Founder approved ${short}` });
    return { status: 200, run: toRun(getStored(id)!) };
  }

  if (action.action === "edit") {
    updateRun(id, (r) => {
      r.assumptions = r.assumptions.map((a) =>
        a.key === key
          ? {
              ...a,
              low: action.low,
              base: action.base,
              high: action.high,
              reason: action.note,
              status: "approved",
              origin: "founder",
              revision: a.revision + 1,
            }
          : a,
      );
    });
    addEvent(id, {
      step: "gate2",
      level: "info",
      text: `Founder set ${short} to ${valuesText(action)} (low, base, high)`,
    });
    return { status: 200, run: toRun(getStored(id)!) };
  }

  const at = new Date().toISOString();
  updateRun(id, (r) => {
    r.assumptions = r.assumptions.map((a) =>
      a.key === key ? { ...a, status: "reworking", rejections: [...a.rejections, { reason: action.reason, at }] } : a,
    );
    if (!r.progress) r.progress = progress("rework", key);
  });
  addEvent(id, { step: "gate2", level: "info", text: `Founder rejected ${short}: ${action.reason}` });
  enqueue({ runId: id, step: "rework", run: () => reworkJob(id, key) });
  return { status: 202, run: toRun(getStored(id)!) };
}

async function reworkJob(id: string, key: AssumptionKey): Promise<void> {
  const short = ASSUMPTION_META[key].short;
  // Progress follows the rows still in rework, and only while the run is in review.
  const nextProgress = (r: StoredRun) => {
    if (r.status !== "review") return;
    const next = r.assumptions.find((a) => a.status === "reworking");
    r.progress = next ? progress("rework", next.key) : null;
  };
  try {
    const before = getStored(id);
    if (!before) return;
    const start = before.assumptions.find((a) => a.key === key);
    if (before.status !== "review" || !start || start.status !== "reworking" || !before.counts) {
      updateRun(id, nextProgress);
      return;
    }
    const run = updateRun(id, (r) => {
      r.progress = progress("rework", key);
    });
    const row = run.assumptions.find((a) => a.key === key)!;
    const res = await rework({ description: run.description, counts: run.counts!, row }, stepContext(id, "rework"));
    // Applied only to the same row still waiting for this rework: a restart sweep on
    // another server can put it back to pending, and the founder can then approve it.
    let applied = false;
    updateRun(id, (r) => {
      const now = r.assumptions.find((a) => a.key === key);
      if (r.status === "review" && now?.status === "reworking" && now.revision === row.revision) {
        r.assumptions = r.assumptions.map((a) => (a.key === key ? res.row : a));
        applied = true;
      }
      nextProgress(r);
    });
    if (!applied) {
      addEvent(id, {
        step: "rework",
        level: "warn",
        text: `The rework of ${short} ended after the row had changed; its answer was not used`,
      });
      return;
    }
    addEvent(
      id,
      res.reworked
        ? {
            step: "rework",
            level: "info",
            text: `The agent reworked ${short} from ${valuesText(row)} to ${valuesText(res.row)} (low, base, high)`,
          }
        : { step: "rework", level: "warn", text: REWORK_FAILED_TEXT },
    );
  } catch (err) {
    // A failed rework never loses the review: the row goes back to pending.
    console.error(`run ${id} rework:`, err);
    if (!getStored(id)) return;
    updateRun(id, (r) => {
      r.assumptions = r.assumptions.map((a) => (a.key === key && a.status === "reworking" ? { ...a, status: "pending" } : a));
      nextProgress(r);
    });
    addEvent(id, { step: "rework", level: "error", text: REWORK_FAILED_TEXT });
  }
}

// ---- POST /api/runs/:id/finalize ----

export function finalizeRun(id: string): Run {
  const run = mustGet(id);
  if (run.status !== "review") throw new ApiFailure(409, "wrong_state", "The run is not in review");
  const waiting = ASSUMPTION_KEYS.filter((k) => run.assumptions.find((a) => a.key === k)?.status !== "approved");
  if (waiting.length) {
    throw new ApiFailure(409, "unapproved", "Approve or edit every assumption first", waiting);
  }
  updateRun(id, (r) => {
    r.status = "finalizing";
    r.progress = progress("questions");
  });
  addEvent(id, { step: "gate2", level: "info", text: "Founder approved every assumption and asked for the slide" });
  enqueue({ runId: id, step: "questions", run: () => questionsJob(id) });
  return toRun(getStored(id)!);
}

async function questionsJob(id: string): Promise<void> {
  await guarded(id, "questions", async () => {
    const run = inStep(id, "questions", (r) => {
      r.progress = progress("questions");
    });
    if (!run) return; // failed while the job waited in the queue
    const counts = run.counts!;
    const market = computeMarket(counts, run.assumptions);
    if (!market) throw new Error("the market cannot be computed from these assumptions");
    const res = await questions({ counts, assumptions: run.assumptions, market }, stepContext(id, "questions"));
    const stats = toRun(getStored(id)!).stats;
    const finishedAt = new Date().toISOString();
    const markdown = slideMarkdown({
      description: run.description,
      counts,
      assumptions: run.assumptions,
      market,
      questions: res.questions,
      questionsMissing: res.missing,
      stats,
    });
    const applied = finishStep(id, "questions", (r) => {
      r.result = {
        finalizedAt: finishedAt,
        questions: res.questions,
        questionsMissing: res.missing,
        sources: slideSources(counts),
        markdown,
      };
      r.status = "done";
      r.finishedAt = finishedAt;
      r.progress = null;
    });
    if (!applied) return;
    addEvent(
      id,
      res.missing
        ? {
            step: "questions",
            level: "warn",
            text: `The agent could not write the investor questions in ${MAX_ATTEMPTS} attempts; the slide says they are missing`,
          }
        : { step: "questions", level: "info", text: "The agent wrote three investor questions; the slide is ready" },
    );
  });
}
