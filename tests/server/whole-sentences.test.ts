// Model text fields the Ollama grammar closed at maxLength keep only whole sentences.
import { describe, expect, it } from "vitest";
import { checkRow, wholeSentences, withoutStrayQuote } from "@/lib/server/steps/shared";

describe("wholeSentences", () => {
  it("only trims a string under the limit", () => {
    expect(wholeSentences("  A short reason, no end mark  ", 240)).toEqual({ text: "A short reason, no end mark", cut: false });
  });

  it("keeps the whole sentences of a string that reached the limit", () => {
    const text = "The description gives 49 EUR. Competitor pricing in similar tools suggests this is reasonable and could";
    expect(wholeSentences(text, text.length)).toEqual({ text: "The description gives 49 EUR.", cut: false });
  });

  it("does not cut at a decimal point", () => {
    const text = "A share of 2.5 is low. The rest is cut and";
    expect(wholeSentences(text, text.length).text).toBe("A share of 2.5 is low.");
  });

  it("marks a string that reached the limit with no whole sentence as cut", () => {
    const text = "x".repeat(20);
    expect(wholeSentences(text, 20)).toEqual({ text, cut: true });
  });

  it("closes questions only at a question mark", () => {
    const text = "Do firms bill from the same tool? Is the price. And then";
    expect(wholeSentences(text, text.length, "?").text).toBe("Do firms bill from the same tool?");
  });
});

describe("checkRow with a cut reason", () => {
  const row = { low: 40, base: 49, high: 59, challenge: "Is 49 EUR the price firms pay?" };

  it("fails a reason the grammar cut with no whole sentence", () => {
    const reason = "y".repeat(240);
    expect(checkRow({ ...row, reason }, "price_per_month", new Set([49]), "r")).toBe("r.reason was cut at 240 characters");
  });

  it("passes a cut reason that still has a whole sentence", () => {
    const reason = ("The description states 49 EUR per firm per month. " + "z".repeat(240)).slice(0, 240);
    expect(checkRow({ ...row, reason }, "price_per_month", new Set([49]), "r")).toBeNull();
  });
});

describe("stray closing quote", () => {
  it("drops an unmatched quote after the question mark", () => {
    expect(withoutStrayQuote('Are architects 37% of the 71.1 group?"')).toBe("Are architects 37% of the 71.1 group?");
    expect(withoutStrayQuote("Is the price right?”")).toBe("Is the price right?");
  });

  it("keeps a quoted phrase", () => {
    expect(withoutStrayQuote('Do firms call it "timesheets"')).toBe('Do firms call it "timesheets"');
    expect(withoutStrayQuote("Is it “project tracking”")).toBe("Is it “project tracking”");
  });

  it("passes the question check with the stray quote the model wrote in the demo run", () => {
    const answer = {
      low: 10,
      base: 37,
      high: 50,
      reason: "Adjusted base to 37% to reflect the architects' share of 71.1.",
      challenge: 'Are architects specifically represented as 37% within the 71.1 group?"',
    };
    expect(checkRow(answer, "segment_share", new Set([10, 37, 50, 71.1]), "r")).toBeNull();
  });
});
