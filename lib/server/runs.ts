// Reads and writes runs, model calls and events. A Run is assembled from its row,
// its calls and events, the live queue position, and market and stats computed on read.
import { randomBytes } from "node:crypto";
import type {
  ActivityCandidate,
  ActivityChoice,
  ApiError,
  Assumption,
  Counts,
  ModelCall,
  NaceGroup,
  Progress,
  Run,
  RunEvent,
  RunStatus,
  SlideResult,
  StepName,
} from "@/lib/types";
import type { AttemptRecord } from "./attempts";
import { handMinutes } from "./config";
import { db } from "./db";
import { countryLabel } from "./eurostat";
import { llmConfig } from "./llm";
import { computeMarket } from "./market";
import { jobsAhead } from "./queue";

// The stored part of a run: everything except calls, events, market and stats.
export interface StoredRun {
  id: string;
  createdAt: string;
  finishedAt: string | null;
  description: string;
  country: string;
  drill: boolean;
  status: RunStatus;
  progress: Progress | null;
  shortlist: NaceGroup[];
  candidates: ActivityCandidate[];
  candidatesOrigin: "agent" | "keyword";
  choice: ActivityChoice | null;
  counts: Counts | null;
  assumptions: Assumption[];
  result: SlideResult | null;
  error: ApiError | null;
}

interface RunRow {
  id: string;
  created_at: string;
  finished_at: string | null;
  description: string;
  country: string;
  drill: number;
  status: string;
  progress_json: string | null;
  shortlist_json: string;
  candidates_json: string;
  candidates_origin: string;
  choice_json: string | null;
  counts_json: string | null;
  assumptions_json: string;
  result_json: string | null;
  error_json: string | null;
}

const parse = <T>(s: string | null): T | null => (s === null ? null : (JSON.parse(s) as T));
const str = (v: unknown): string | null => (v === null || v === undefined ? null : JSON.stringify(v));

export function newRunId(): string {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
  return Array.from(randomBytes(10), (b) => alphabet[b % 36]).join("");
}

function fromRow(r: RunRow): StoredRun {
  return {
    id: r.id,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
    description: r.description,
    country: r.country,
    drill: r.drill === 1,
    status: r.status as RunStatus,
    progress: parse<Progress>(r.progress_json),
    shortlist: parse<NaceGroup[]>(r.shortlist_json) ?? [],
    candidates: parse<ActivityCandidate[]>(r.candidates_json) ?? [],
    candidatesOrigin: r.candidates_origin === "keyword" ? "keyword" : "agent",
    choice: parse<ActivityChoice>(r.choice_json),
    counts: parse<Counts>(r.counts_json),
    assumptions: parse<Assumption[]>(r.assumptions_json) ?? [],
    result: parse<SlideResult>(r.result_json),
    error: parse<ApiError>(r.error_json),
  };
}

export function insertRun(run: StoredRun): void {
  db()
    .prepare(
      `INSERT INTO runs (id, created_at, finished_at, description, country, drill, status, progress_json,
        shortlist_json, candidates_json, candidates_origin, choice_json, counts_json, assumptions_json,
        result_json, error_json)
       VALUES (@id, @created_at, @finished_at, @description, @country, @drill, @status, @progress_json,
        @shortlist_json, @candidates_json, @candidates_origin, @choice_json, @counts_json, @assumptions_json,
        @result_json, @error_json)`,
    )
    .run(toRow(run));
}

function toRow(run: StoredRun): RunRow {
  return {
    id: run.id,
    created_at: run.createdAt,
    finished_at: run.finishedAt,
    description: run.description,
    country: run.country,
    drill: run.drill ? 1 : 0,
    status: run.status,
    progress_json: str(run.progress),
    shortlist_json: JSON.stringify(run.shortlist),
    candidates_json: JSON.stringify(run.candidates),
    candidates_origin: run.candidatesOrigin,
    choice_json: str(run.choice),
    counts_json: str(run.counts),
    assumptions_json: JSON.stringify(run.assumptions),
    result_json: str(run.result),
    error_json: str(run.error),
  };
}

export function getStored(id: string): StoredRun | null {
  const row = db().prepare("SELECT * FROM runs WHERE id = ?").get(id) as RunRow | undefined;
  return row ? fromRow(row) : null;
}

// Reads the run, applies the change and writes it back in one synchronous step,
// so no other request or job can interleave.
export function updateRun(id: string, change: (run: StoredRun) => void): StoredRun {
  const conn = db();
  return conn.transaction(() => {
    const run = getStored(id);
    if (!run) throw new Error(`No run with id ${id}`);
    change(run);
    const row = toRow(run);
    conn
      .prepare(
        `UPDATE runs SET finished_at = @finished_at, status = @status, progress_json = @progress_json,
          shortlist_json = @shortlist_json, candidates_json = @candidates_json,
          candidates_origin = @candidates_origin, choice_json = @choice_json, counts_json = @counts_json,
          assumptions_json = @assumptions_json, result_json = @result_json, error_json = @error_json
         WHERE id = @id`,
      )
      .run(row);
    return run;
  })();
}

export function addEvent(runId: string, event: Omit<RunEvent, "at"> & { at?: string }): void {
  db()
    .prepare("INSERT INTO events (run_id, at, step, level, text) VALUES (?, ?, ?, ?, ?)")
    .run(runId, event.at ?? new Date().toISOString(), event.step, event.level, event.text);
}

export function addCall(runId: string, rec: AttemptRecord): void {
  db()
    .prepare(
      `INSERT INTO model_calls (run_id, step, attempt, provider, model, prompt_tokens, completion_tokens, ms, ok, error, drill, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      runId,
      rec.step,
      rec.attempt,
      rec.provider,
      rec.model,
      rec.promptTokens,
      rec.completionTokens,
      Math.round(rec.ms),
      rec.ok ? 1 : 0,
      rec.error,
      rec.drill ? 1 : 0,
      rec.at,
    );
}

function callsOf(runId: string): ModelCall[] {
  const rows = db()
    .prepare("SELECT * FROM model_calls WHERE run_id = ? ORDER BY id")
    .all(runId) as Array<{
    id: number;
    step: string;
    attempt: number;
    provider: string;
    model: string;
    prompt_tokens: number | null;
    completion_tokens: number | null;
    ms: number;
    ok: number;
    error: string | null;
    drill: number;
    at: string;
  }>;
  // Ids count from 1 inside each run, as the step log shows them.
  return rows.map((r, i) => ({
    id: i + 1,
    step: r.step as ModelCall["step"],
    attempt: r.attempt,
    provider: r.provider as ModelCall["provider"],
    model: r.model,
    promptTokens: r.prompt_tokens,
    completionTokens: r.completion_tokens,
    ms: r.ms,
    ok: r.ok === 1,
    error: r.error,
    drill: r.drill === 1,
    at: r.at,
  }));
}

function eventsOf(runId: string): RunEvent[] {
  return db()
    .prepare("SELECT at, step, level, text FROM events WHERE run_id = ? ORDER BY id")
    .all(runId) as RunEvent[];
}

export function toRun(stored: StoredRun): Run {
  const calls = callsOf(stored.id);
  const events = eventsOf(stored.id);
  const cfg = llmConfig();
  const last = calls.length ? calls[calls.length - 1] : null;
  const end = stored.finishedAt ? Date.parse(stored.finishedAt) : Date.now();
  const progress = stored.progress ? { ...stored.progress, queuedBehind: jobsAhead(stored.id) } : null;
  return {
    id: stored.id,
    createdAt: stored.createdAt,
    finishedAt: stored.finishedAt,
    description: stored.description,
    country: stored.country,
    countryLabel: countryLabel(stored.country),
    drill: stored.drill,
    status: stored.status,
    progress,
    shortlist: stored.shortlist,
    candidates: stored.candidates,
    candidatesOrigin: stored.candidatesOrigin,
    choice: stored.choice,
    counts: stored.counts,
    assumptions: stored.assumptions,
    market: computeMarket(stored.counts, stored.assumptions),
    result: stored.result,
    calls,
    events,
    stats: {
      provider: last?.provider ?? cfg.provider,
      model: last?.model || cfg.model,
      modelCalls: calls.length,
      promptTokens: calls.reduce((s, c) => s + (c.promptTokens ?? 0), 0),
      completionTokens: calls.reduce((s, c) => s + (c.completionTokens ?? 0), 0),
      modelSeconds: Math.round(calls.reduce((s, c) => s + c.ms, 0) / 100) / 10,
      wallSeconds: Math.max(0, Math.round((end - Date.parse(stored.createdAt)) / 1000)),
      handMinutes: handMinutes(),
    },
    error: stored.error,
  };
}

export function loadRun(id: string): Run | null {
  const stored = getStored(id);
  return stored ? toRun(stored) : null;
}

export const RUNNING_STATUSES: RunStatus[] = ["classifying", "fetching", "drafting", "finalizing"];

const STATUS_STEP: Partial<Record<RunStatus, StepName>> = {
  classifying: "classify",
  fetching: "fetch",
  drafting: "draft",
  finalizing: "questions",
  review: "rework",
};

export const RESTART_MESSAGE = "The server restarted during this step. Start a new run.";

// At server start: runs left in a running status cannot resume, so they fail with a
// message; rows left in rework go back to pending. Runs older than 30 days are deleted.
export function sweepRuns(now = new Date()): { failed: number; deleted: number } {
  const conn = db();
  const ids = (
    conn
      .prepare(
        `SELECT id FROM runs WHERE status IN (${RUNNING_STATUSES.map(() => "?").join(",")}) OR (status = 'review' AND progress_json IS NOT NULL)`,
      )
      .all(...RUNNING_STATUSES) as Array<{ id: string }>
  ).map((r) => r.id);
  let failed = 0;
  for (const id of ids) {
    let step: StepName = "classify";
    let text = RESTART_MESSAGE;
    updateRun(id, (run) => {
      step = run.progress?.step ?? STATUS_STEP[run.status] ?? "classify";
      run.progress = null;
      if (run.status === "review") {
        for (const a of run.assumptions) if (a.status === "reworking") a.status = "pending";
        text = "The server restarted during the rework. Reject the row again, edit it or approve it.";
        return;
      }
      failed++;
      run.status = "failed";
      run.finishedAt = now.toISOString();
      run.error = { code: "internal", message: RESTART_MESSAGE };
    });
    addEvent(id, { step, level: "error", text });
  }
  const cutoff = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const old = (conn.prepare("SELECT id FROM runs WHERE created_at < ?").all(cutoff) as Array<{ id: string }>).map(
    (r) => r.id,
  );
  const del = conn.transaction((list: string[]) => {
    for (const id of list) {
      conn.prepare("DELETE FROM model_calls WHERE run_id = ?").run(id);
      conn.prepare("DELETE FROM events WHERE run_id = ?").run(id);
      conn.prepare("DELETE FROM runs WHERE id = ?").run(id);
    }
  });
  del(old);
  return { failed, deleted: old.length };
}
