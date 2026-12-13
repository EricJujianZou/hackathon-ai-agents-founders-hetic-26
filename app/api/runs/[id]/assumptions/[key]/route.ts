// STUB: returns the ARCH.md contract example. The backend builder replaces it.
import { runReview, runReworking, stubJson } from "../../../../_stub/runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/runs/:id/assumptions/:key: gate 2, approve, edit or reject one row.
// The stub answers 202 with a reworking row for "reject" and 200 with the review example otherwise.
export async function POST(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  return body.action === "reject" ? stubJson(runReworking, 202) : stubJson(runReview, 200);
}
