// STUB: returns the ARCH.md contract example. The backend builder replaces it.
import { runFetching, stubJson } from "../../../_stub/runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/runs/:id/activity: gate 1, record the group and bands, then fetch and draft.
export async function POST(): Promise<Response> {
  return stubJson(runFetching, 202);
}
