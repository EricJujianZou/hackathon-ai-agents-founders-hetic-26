// POST /api/runs/:id/assumptions/:key: gate 2, one row at a time. approve and edit
// answer 200; reject answers 202 and queues a model rework of the row.
import { handle, json, readJson } from "@/lib/server/http";
import { actOnAssumption } from "@/lib/server/workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string; key: string }> },
): Promise<Response> {
  return handle(async () => {
    const { id, key } = await ctx.params;
    const { status, run } = actOnAssumption(id, key, await readJson(req));
    return json(run, status);
  });
}
