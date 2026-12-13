// TAM, SAM, SOM and sensitivity, computed in code. The contract example assumptions
// must give exactly the market object of the GET /api/runs/:id example in ARCH.md.
import { describe, expect, it } from "vitest";
import { bandRangeLabel, computeMarket } from "@/lib/server/market";
import { DEMO_COUNTS, demoAssumptions } from "./helpers";

describe("computeMarket", () => {
  it("gives the contract example market from the example counts and assumptions", () => {
    expect(computeMarket(DEMO_COUNTS, demoAssumptions())).toEqual({
      currency: "EUR",
      tam: { low: 11126115, base: 19570551, high: 35432397 },
      sam: { low: 499473, base: 878560, high: 1590629 },
      som: { low: 9989, base: 43928, high: 159063 },
      formula: {
        tam: "95,095 firms x 35% x 49 EUR x 12 = 19,570,551 EUR",
        sam: "4,269 firms x 35% x 49 EUR x 12 = 878,560 EUR",
        som: "878,560 EUR x 5% = 43,928 EUR",
      },
      sensitivity: [
        { key: "capture_share", label: "Share of SAM won in 3 years", somAtLow: 17571, somAtHigh: 87856, swing: 70285, widest: true },
        { key: "price_per_month", label: "Price per firm per month", somAtLow: 34963, somAtHigh: 61858, swing: 26895, widest: false },
        { key: "segment_share", label: "Share of these firms that fit", somAtLow: 31377, somAtHigh: 56479, swing: 25102, widest: false },
      ],
      allApproved: false,
    });
  });

  it("sets allApproved only when all three rows are approved", () => {
    expect(computeMarket(DEMO_COUNTS, demoAssumptions("approved"))!.allApproved).toBe(true);
    const rows = demoAssumptions("approved");
    rows[2].status = "pending";
    expect(computeMarket(DEMO_COUNTS, rows)!.allApproved).toBe(false);
  });

  it("is null until every row has values, and null without counts", () => {
    const rows = demoAssumptions();
    rows[1] = { ...rows[1], low: null, base: null, high: null };
    expect(computeMarket(DEMO_COUNTS, rows)).toBeNull();
    expect(computeMarket(null, demoAssumptions())).toBeNull();
  });

  it("leaves withheld bands out of SAM through bandsSum", () => {
    const counts = {
      ...DEMO_COUNTS,
      bands: [DEMO_COUNTS.bands[0], { band: "20-49" as const, value: null, flag: "C", flagLabel: "confidential" }],
      bandsSum: 2836,
      withheldBands: ["20-49" as const],
    };
    const m = computeMarket(counts, demoAssumptions())!;
    expect(m.sam.base).toBe(Math.round(2836 * 0.35 * 49 * 12));
    expect(m.tam.base).toBe(19570551);
  });
});

describe("bandRangeLabel", () => {
  it("joins neighbouring bands and lists the others", () => {
    expect(bandRangeLabel(["10-19", "20-49"])).toBe("10 to 49");
    expect(bandRangeLabel(["0_1", "20-49", "GE250"])).toBe("0 to 1, 20 to 49, 250 or more");
    expect(bandRangeLabel(["50-249", "GE250"])).toBe("50 or more");
  });
});
