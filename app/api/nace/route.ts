// GET /api/nace?q=<text>: search the 246 activity groups by code or label words.
// An empty q returns every group in code order.
import type { NaceSearchResponse } from "@/lib/types";
import { ApiFailure, handle, json } from "@/lib/server/http";
import { searchGroups } from "@/lib/server/nace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_QUERY_LENGTH = 60;

export async function GET(req: Request): Promise<Response> {
  return handle(() => {
    const q = new URL(req.url).searchParams.get("q") ?? "";
    if (q.length > MAX_QUERY_LENGTH) {
      throw new ApiFailure(400, "invalid_input", `Search text is longer than ${MAX_QUERY_LENGTH} characters`);
    }
    const body: NaceSearchResponse = { groups: searchGroups(q) };
    return json(body);
  });
}
