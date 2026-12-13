// Opt-in live test of the Eurostat API. Skipped unless LIVE=1. Run by hand:
//   LIVE=1 npx vitest run tests/server/eurostat.live.test.ts
// Eurostat is a free public API with no key.
import { describe, expect, it } from "vitest";
import { getCounts } from "@/lib/server/eurostat";

describe.skipIf(process.env.LIVE !== "1")("Eurostat live", () => {
  it("answers France 71.1 with a total and both bands", { timeout: 30_000 }, async () => {
    const out = await getCounts("FR", "M711", ["10-19", "20-49"], { useCache: false, timeoutMs: 20_000 });
    expect(out.event.text).toMatch(/^Eurostat answered in/);
    const c = out.counts!;
    expect(c.source.origin).toBe("live");
    expect(c.source.year).toBeGreaterThanOrEqual(2023);
    expect(c.total.value).toBeGreaterThan(50_000);
    expect(c.bands.map((b) => b.band)).toEqual(["10-19", "20-49"]);
    expect(c.bandsSum).toBeGreaterThan(1000);
    expect(c.source.updated).toMatch(/^\d{4}-\d{2}-\d{2}/);
  });
});
