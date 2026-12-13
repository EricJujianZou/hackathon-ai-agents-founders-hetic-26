// GET /api/nace and the keyword shortlist.
import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/nace/route";
import { shortlistDetail } from "@/lib/server/nace";
import { SAMPLE } from "@/lib/types";
import { jsonRequest } from "./helpers";

async function search(q: string) {
  const res = await GET(jsonRequest(`/api/nace?q=${encodeURIComponent(q)}`));
  return { status: res.status, body: await res.json() };
}

describe("GET /api/nace", () => {
  it("finds 71.1 for ?q=archi, with the contract shape", async () => {
    const { status, body } = await search("archi");
    expect(status).toBe(200);
    expect(body.groups).toContainEqual({
      code: "M711",
      display: "71.1",
      label: "Architectural and engineering activities and related technical consultancy",
    });
  });

  it("finds a group by its code in any form", async () => {
    for (const q of ["M711", "71.1", "711"]) {
      expect((await search(q)).body.groups[0].code).toBe("M711");
    }
  });

  it("returns all 246 groups in code order for an empty query", async () => {
    const res = await GET(jsonRequest("/api/nace"));
    const { groups } = await res.json();
    expect(groups).toHaveLength(246);
    const codes = groups.map((g: { code: string }) => g.code);
    expect(codes).toEqual([...codes].sort());
  });

  it("returns an empty list when nothing matches", async () => {
    expect((await search("zzzzqq")).body).toEqual({ groups: [] });
  });

  it("answers 400 for a query over 60 characters", async () => {
    const { status, body } = await search("a".repeat(61));
    expect(status).toBe(400);
    expect(body).toEqual({ error: { code: "invalid_input", message: "Search text is longer than 60 characters" } });
  });
});

describe("keyword shortlist", () => {
  it("puts 71.1 and 74.1 in the at most 20 groups shortlisted for the sample", () => {
    const { groups, matched } = shortlistDetail(SAMPLE.description);
    expect(groups.length).toBeGreaterThanOrEqual(3);
    expect(groups.length).toBeLessThanOrEqual(20);
    expect(groups.length).toBeGreaterThan(matched);
    expect(matched).toBeGreaterThan(0);
    const codes = groups.map((g) => g.code);
    expect(codes[0]).toBe("M711");
    expect(codes).toContain("M741");
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("finds nothing for a description with no activity words", () => {
    expect(shortlistDetail("zzzz qqqq xxxx yyyy wwww")).toEqual({ groups: [], matched: 0 });
  });
});
