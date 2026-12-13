// Eurostat parsing (JSON-stat 2.0), the year rule, withheld cells, and the snapshot
// fallback when the API refuses.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type JsonStat, getCounts, parseCounts } from "@/lib/server/eurostat";
import { resetDb } from "./helpers";

const fixture = (): JsonStat =>
  JSON.parse(readFileSync(join(__dirname, "fixtures", "eurostat-FR-M711.json"), "utf8")) as JsonStat;

// Flat index of a cell in the fixture: sizes [freq 1, indic 1, nace 1, size_emp 8, geo 1, time 2].
function flat(ds: JsonStat, band: string, year: string): string {
  const bandIdx = (ds.dimension.size_emp.category.index as Record<string, number>)[band];
  const timeIdx = (ds.dimension.time.category.index as Record<string, number>)[year];
  return String(bandIdx * 2 + timeIdx);
}

beforeEach(() => resetDb());
afterEach(() => vi.unstubAllGlobals());

describe("parseCounts", () => {
  it("reads France 71.1 for 2024: total 95,095, bands 2,836 and 1,433", () => {
    const parsed = parseCounts(fixture(), "FR", "M711", ["20-49", "10-19"]);
    expect(parsed).not.toBeNull();
    expect(parsed!.year).toBe(2024);
    expect(parsed!.total).toEqual({ band: "TOTAL", value: 95095, flag: null, flagLabel: null });
    // Bands come back in SIZE_BANDS order whatever order they were asked in.
    expect(parsed!.bands).toEqual([
      { band: "10-19", value: 2836, flag: null, flagLabel: null },
      { band: "20-49", value: 1433, flag: null, flagLabel: null },
    ]);
    expect(parsed!.updated).toBe("2026-09-30T11:00:00+0200");
  });

  it("gives value null for a cell flagged confidential, even when a value is present", () => {
    const ds = fixture();
    (ds.status as Record<string, string>)[flat(ds, "10-19", "2024")] = "|C";
    const parsed = parseCounts(ds, "FR", "M711", ["10-19", "20-49"])!;
    expect(parsed.bands[0]).toEqual({ band: "10-19", value: null, flag: "C", flagLabel: "confidential" });
    expect(parsed.bands[1].value).toBe(1433);
  });

  it("keeps the label of a non-confidential flag", () => {
    const ds = fixture();
    (ds.status as Record<string, string>)[flat(ds, "20-49", "2024")] = "e";
    const parsed = parseCounts(ds, "FR", "M711", ["20-49"])!;
    expect(parsed.bands[0]).toEqual({ band: "20-49", value: 1433, flag: "e", flagLabel: "estimated" });
  });

  it("picks the year before when 2024 has no TOTAL, and reads the bands for that year", () => {
    const ds = fixture();
    delete (ds.value as Record<string, number>)[flat(ds, "TOTAL", "2024")];
    const parsed = parseCounts(ds, "FR", "M711", ["10-19", "20-49"])!;
    expect(parsed.year).toBe(2023);
    expect(parsed.total.value).toBe(92990);
    expect(parsed.bands.map((b) => b.value)).toEqual([2689, 1321]);
  });

  it("returns null for a group or country the dataset does not hold", () => {
    expect(parseCounts(fixture(), "FR", "M712", ["10-19"])).toBeNull();
    expect(parseCounts(fixture(), "DE", "M711", ["10-19"])).toBeNull();
  });
});

describe("getCounts", () => {
  it("answers from the bundled snapshot when the Eurostat URL refuses", async () => {
    const out = await getCounts("FR", "M711", ["10-19", "20-49"], {
      baseUrl: "http://127.0.0.1:1/eurostat",
      useCache: false,
    });
    expect(out.counts).not.toBeNull();
    const c = out.counts!;
    expect(c.total.value).toBe(95095);
    expect(c.bandsSum).toBe(4269);
    expect(c.withheldBands).toEqual([]);
    expect(c.source.origin).toBe("snapshot");
    expect(c.source.snapshotDate).toBe("2026-12-13");
    expect(c.source.apiUrl).toContain("ec.europa.eu");
    expect(out.event.level).toBe("warn");
    expect(out.event.text).toMatch(/^Eurostat could not be reached; using the snapshot of 2026-12-13$/);
  });

  it("uses the live answer when Eurostat answers, then reuses it from the cache", async () => {
    const fetchMock = vi.fn(async () => Response.json(fixture()));
    vi.stubGlobal("fetch", fetchMock);
    const first = await getCounts("FR", "M711", ["10-19", "20-49"]);
    expect(first.counts!.source.origin).toBe("live");
    expect(first.counts!.source.year).toBe(2024);
    expect(first.counts!.group.display).toBe("71.1");
    expect(first.counts!.geoLabel).toBe("France");
    expect(first.event.text).toMatch(/^Eurostat answered in \d+\.\d s; latest year with a total is 2024$/);
    const second = await getCounts("FR", "M711", ["10-19"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second.counts!.bands.map((b) => b.value)).toEqual([2836]);
    expect(second.event.text).toMatch(/^Eurostat answer reused from/);
  });

  it("falls back to the snapshot on an HTTP error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    const out = await getCounts("FR", "M711", ["10-19"], { useCache: false });
    expect(out.counts!.source.origin).toBe("snapshot");
    expect(out.event.text).toMatch(/^Eurostat answered HTTP 503; using the snapshot/);
  });

  it("reports no data for a group Eurostat does not count in that country", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(fixture())));
    const out = await getCounts("FR", "M712", ["10-19"], { useCache: false });
    expect(out.counts).toBeNull();
    expect(out.event.level).toBe("error");
  });
});
