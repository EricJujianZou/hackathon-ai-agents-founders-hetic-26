import { describe, expect, it } from "vitest";
import { withoutDashes } from "@/lib/client/format";

describe("withoutDashes", () => {
  it("turns a number range into words", () => {
    expect(withoutDashes("firms with 10–19 employees")).toBe("firms with 10 to 19 employees");
    expect(withoutDashes("bands 2 — 9")).toBe("bands 2 to 9");
  });

  it("turns a dash between words into a comma", () => {
    expect(withoutDashes("the price — not the count — moves SOM")).toBe("the price, not the count, moves SOM");
    expect(withoutDashes("growth — slow")).toBe("growth, slow");
  });

  it("turns an unspaced dash between letters into a hyphen", () => {
    expect(withoutDashes("price–value ratio")).toBe("price-value ratio");
  });

  it("leaves no stray comma before punctuation or at the ends", () => {
    expect(withoutDashes("Is 35% right —?")).toBe("Is 35% right?");
    expect(withoutDashes("— starts here, — and ends —")).toBe("starts here, and ends");
  });

  it("keeps hyphens and ISO dates", () => {
    const text = "Snapshot of 2026-12-13 for small-firm counts";
    expect(withoutDashes(text)).toBe(text);
  });
});
