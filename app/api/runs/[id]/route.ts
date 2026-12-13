// GET /api/runs/:id: the whole run state. The frontend polls it every second while
// progress is not null.
import { ApiFailure, handle, json } from "@/lib/server/http";
import { loadRun } from "@/lib/server/runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const { id } = await ctx.params;
    const run = loadRun(id);
    if (!run) throw new ApiFailure(404, "not_found", `No run with id ${id}`);
    return json(run);
  });
}
