// STUB: returns the ARCH.md contract example. The backend builder replaces it.
import { runCreated, stubJson } from "../_stub/runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/runs: create a run and start step 1.
export async function POST(): Promise<Response> {
  return stubJson(runCreated, 202);
}
