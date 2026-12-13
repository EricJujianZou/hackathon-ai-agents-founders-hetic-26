// STUB: returns the ARCH.md contract example. The backend builder replaces it.
import { runDone, runReview, stubJson } from "../../_stub/runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/runs/:id: the whole run state.
// The stub returns the finished run for the id "done" and the gate 2 example for any other id.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return stubJson(id === "done" ? runDone : runReview);
}
