// POST /api/runs: create a run and start step 1 (keyword shortlist, then the model
// picks 3 activity groups in the background). Answers 202 with the run at once.
import { handle, json, readJson } from "@/lib/server/http";
import { createRun } from "@/lib/server/workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  return handle(async () => json(createRun(await readJson(req)), 202));
}
