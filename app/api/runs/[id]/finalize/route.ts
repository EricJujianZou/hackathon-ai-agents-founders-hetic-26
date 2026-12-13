// POST /api/runs/:id/finalize: refused with 409 until every assumption is approved;
// then the model writes the investor questions and the server builds the slide.
import { handle, json, readJson } from "@/lib/server/http";
import { finalizeRun } from "@/lib/server/workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const { id } = await ctx.params;
    await readJson(req); // the body is {}; a body that is not JSON still gets a 400
    return json(finalizeRun(id), 202);
  });
}
