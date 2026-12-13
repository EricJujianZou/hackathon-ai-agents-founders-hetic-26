// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunView } from "@/components/RunView";
import type { Run } from "@/lib/types";
import { activity202, createRun202, getRun200, nace200 } from "./contract-examples";
import { fullRun, mockFetch } from "./helpers";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) =>
    createElement("a", { href }, children as string),
}));

const track = vi.fn();
beforeEach(() => {
  window.umami = { track };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  track.mockReset();
});

const pickRun: Run = fullRun({
  status: "pick_activity",
  progress: null,
  choice: null,
  counts: null,
  assumptions: [],
  market: null,
  calls: getRun200.calls.slice(0, 1),
  events: getRun200.events.slice(0, 1),
});

describe("Pick activity screen", () => {
  it("shows outline rows while classifying", async () => {
    mockFetch(() => ({ status: 200, body: createRun202 }));
    render(createElement(RunView, { id: "r7k2m9x4qa", repoUrl: null }));

    expect(await screen.findByText("Which activity are your buyers in?")).toBeTruthy();
    expect(screen.queryByTestId("candidate-M711")).toBeNull();
    expect(screen.getByTestId("status-line").textContent).toContain("Matching activity codes");
    expect((screen.getByTestId("confirm-activity") as HTMLButtonElement).disabled).toBe(true);
  });

  it("confirms a group and two bands, then shows the fetch step", async () => {
    let current: Run = pickRun;
    const { calls } = mockFetch((method, path) => {
      if (method === "GET" && path === "/api/runs/r7k2m9x4qa") return { status: 200, body: current };
      if (method === "GET" && path === "/api/nace?q=archi") return { status: 200, body: nace200 };
      if (method === "POST" && path === "/api/runs/r7k2m9x4qa/activity") {
        current = fullRun({ ...activity202, market: null, result: null });
        return { status: 202, body: current };
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(createElement(RunView, { id: "r7k2m9x4qa", repoUrl: null }));

    const candidate = await screen.findByTestId("candidate-M711");
    expect(candidate.textContent).toContain("71.1");
    expect(candidate.textContent).toContain("Architecture firms are classified in this group");
    const confirm = screen.getByTestId("confirm-activity") as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    await user.type(screen.getByTestId("nace-search"), "archi");
    expect((await screen.findByTestId("nace-result-M711")).textContent).toContain("71.1");
    await waitFor(() => expect(track).toHaveBeenCalledWith("nace_search", undefined));

    await user.click(candidate);
    expect(confirm.disabled).toBe(true);
    await user.click(screen.getByTestId("band-10-19"));
    await user.click(screen.getByTestId("band-20-49"));
    expect(confirm.disabled).toBe(false);

    await user.click(confirm);
    await waitFor(() => expect(screen.getByTestId("status-line").textContent).toContain("Fetching Eurostat counts"));
    const post = calls.find((c) => c.method === "POST");
    expect(post?.body).toEqual({ nace: "M711", bands: ["10-19", "20-49"] });
    expect(track).toHaveBeenCalledWith("pick_activity", { nace: "M711", bands: ["10-19", "20-49"], fromCandidates: true });

    // The fetching run renders the slide frame with outlines in place of counts.
    expect(await screen.findByText("Check each assumption")).toBeTruthy();
    expect(screen.queryByTestId("count-total")).toBeNull();
  });

  it("shows the keyword fallback line and no reasons", async () => {
    const keywordRun = fullRun({
      ...pickRun,
      candidatesOrigin: "keyword",
      candidates: pickRun.candidates.map((c) => ({ ...c, reason: "Matched by keyword; the model did not answer" })),
    });
    mockFetch(() => ({ status: 200, body: keywordRun }));
    render(createElement(RunView, { id: "r7k2m9x4qa", repoUrl: null }));

    const line = await screen.findByTestId("keyword-fallback");
    expect(screen.getByTestId("candidate-M711").textContent).not.toContain("Matched by keyword");
    // DESIGN.md Error states: the line sits under the rows it explains.
    const lastRow = screen.getByTestId(`candidate-${keywordRun.candidates.at(-1)!.code}`);
    expect(lastRow.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
