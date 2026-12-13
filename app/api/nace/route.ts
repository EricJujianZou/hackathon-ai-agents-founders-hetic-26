// STUB: returns the ARCH.md contract example. The backend builder replaces it.
import { nace200 } from "../_stub/contract-examples";
import { stubJson } from "../_stub/runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/nace?q=<text>: search the activity groups.
export async function GET(): Promise<Response> {
  return stubJson(nace200);
}
