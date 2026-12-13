// STUB: returns the ARCH.md contract example. The backend builder replaces it.
import { runFinalizing, stubJson } from "../../../_stub/runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/runs/:id/finalize: build the slide once every assumption is approved.
export async function POST(): Promise<Response> {
  return stubJson(runFinalizing, 202);
}
