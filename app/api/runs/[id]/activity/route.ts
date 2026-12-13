// POST /api/runs/:id/activity: gate 1. Records the founder's activity group and size
// bands, then fetches the Eurostat counts and drafts the assumptions in the background.
import { handle, json, readJson } from "@/lib/server/http";
import { pickActivity } from "@/lib/server/workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const { id } = await ctx.params;
    return json(pickActivity(id, await readJson(req)), 202);
  });
}
