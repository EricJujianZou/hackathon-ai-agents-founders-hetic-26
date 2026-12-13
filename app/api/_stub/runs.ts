// Stub data for the route handlers, built from the ARCH.md contract examples.
// The backend builder deletes this folder when the real handlers exist.
// Shortened contract examples are laid over the full GET /api/runs/:id example,
// so every stub body is a complete Run that the frontend can render.
import type { Run } from "@/lib/types";
import {
  activity202,
  assumptionReject202,
  createRun202,
  finalize202,
  finalizeDone200,
  getRun200,
} from "./contract-examples";

// POST /api/runs, 202: status "classifying".
export const runCreated: Run = createRun202;

// GET /api/runs/:id, 200: gate 2, three pending assumptions.
export const runReview: Run = getRun200;

// POST /api/runs/:id/activity, 202: status "fetching", no counts yet.
// market is null because no assumption has values yet (see the Run type).
export const runFetching: Run = { ...getRun200, ...activity202, market: null } as Run;

// POST /api/runs/:id/assumptions/:key with action "reject", 202: the rejected
// row is "reworking"; the other two rows stay as in the review example.
const reworked = assumptionReject202.assumptions ?? [];
export const runReworking: Run = {
  ...getRun200,
  ...assumptionReject202,
  assumptions: getRun200.assumptions.map((a) => reworked.find((r) => r.key === a.key) ?? a),
} as Run;

// POST /api/runs/:id/finalize, 202: status "finalizing".
export const runFinalizing: Run = { ...getRun200, ...finalize202 } as Run;

// GET /api/runs/done, 200: the finished run, so the Slide screen can be built
// before the backend exists. Any other id returns runReview.
export const runDone: Run = { ...getRun200, ...finalizeDone200 } as Run;

export function stubJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "x-stub": "1" } });
}
