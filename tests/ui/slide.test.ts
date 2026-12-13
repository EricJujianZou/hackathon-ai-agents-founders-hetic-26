// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunView } from "@/components/RunView";
import type { Run } from "@/lib/types";
import { finalize202, finalizeDone200, getRun200 } from "./contract-examples";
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

const approvedMarket = { ...getRun200.market!, allApproved: true };
const doneRun: Run = fullRun({
  ...finalizeDone200,
  market: approvedMarket,
  assumptions: getRun200.assumptions.map((a) => ({ ...a, status: "approved" as const })),
});

describe("Slide screen", () => {
  it("shows model questions with no en or em dashes", async () => {
    const result = doneRun.result!;
    const dashed: Run = fullRun({
      ...doneRun,
      result: {
        ...result,
        questions: result.questions.map((q, i) =>
          i === 2 ? { ...q, question: "How many firms with 10–19 employees track time — or none?", why: "Bands 2–9 are withheld." } : q,
        ),
      },
    });
    mockFetch((method, path) => (method === "GET" && path === "/api/runs/dashed" ? { status: 200, body: dashed } : undefined));
    render(createElement(RunView, { id: "dashed", repoUrl: null }));

    const questions = await screen.findAllByTestId("investor-question");
    expect(questions[2].textContent).toContain("firms with 10 to 19 employees track time, or none?");
    expect(questions[2].textContent).toContain("Bands 2 to 9 are withheld.");
    expect(document.body.textContent).not.toMatch(/[–—]/);
  });

  it("shows the figures first, three questions, stats, copy and the repo link", async () => {
    mockFetch((method, path) => (method === "GET" && path === "/api/runs/done" ? { status: 200, body: doneRun } : undefined));
    const user = userEvent.setup();
    render(createElement(RunView, { id: "done", repoUrl: "https://github.com/example/market-count" }));

    expect((await screen.findByTestId("slide-tam")).textContent).toContain("19.6M EUR");
    expect(screen.getByTestId("slide-tam").textContent).toContain("11.1M to 35.4M EUR");
    expect(screen.getByTestId("slide-sam").textContent).toContain("878.6K EUR");
    expect(screen.getByTestId("slide-som").textContent).toContain("43.9K EUR");

    const questions = screen.getAllByTestId("investor-question");
    expect(questions).toHaveLength(3);
    // The question aimed at the widest swing (capture share) is the one marked.
    expect(questions[0].querySelector("mark")).not.toBeNull();
    expect(questions[1].querySelector("mark")).toBeNull();

    expect((screen.getByTestId("formulas") as HTMLDetailsElement).open).toBe(false);
    const stats = screen.getByTestId("run-stats").textContent ?? "";
    expect(stats).toContain("qwen3:4b-instruct-2507-q4_K_M");
    expect(stats).toContain("6 min 54 s");
    expect(stats).not.toContain("By hand");

    await user.click(screen.getByTestId("copy-markdown"));
    expect(await navigator.clipboard.readText()).toBe(doneRun.result!.markdown);
    expect(screen.getByTestId("copy-markdown").textContent).toContain("Copied");
    expect(track).toHaveBeenCalledWith("copy_markdown", undefined);

    expect(screen.getByTestId("repo-link").getAttribute("href")).toBe("https://github.com/example/market-count");
    expect(screen.getByText("Built with AI tools")).toBeTruthy();
    // Opening a finished run is not a completed flow in this visit.
    expect(track).not.toHaveBeenCalledWith("finalize", expect.anything());
  });

  it("shows outline questions while finalizing, then fires finalize when done", async () => {
    let current: Run = fullRun({ ...doneRun, ...finalize202, finishedAt: null });
    mockFetch(() => ({ status: 200, body: current }));
    render(createElement(RunView, { id: "r7k2m9x4qa", repoUrl: null }));

    expect(await screen.findByTestId("slide-tam")).toBeTruthy();
    expect(screen.queryAllByTestId("investor-question")).toHaveLength(0);
    expect((screen.getByTestId("copy-markdown") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("status-line").textContent).toContain("Writing investor questions");
    expect(screen.queryByTestId("repo-link")).toBeNull();

    current = doneRun;
    await waitFor(() => expect(screen.getAllByTestId("investor-question")).toHaveLength(3), { timeout: 3000 });
    expect(track).toHaveBeenCalledWith("finalize", { wallSeconds: 414, modelCalls: 5, provider: "ollama" });
  });

  it("says the questions are missing in one line", async () => {
    const missing = fullRun({
      ...doneRun,
      result: { ...doneRun.result!, questions: [], questionsMissing: true },
    });
    mockFetch(() => ({ status: 200, body: missing }));
    render(createElement(RunView, { id: "done", repoUrl: null }));

    expect((await screen.findByTestId("questions-missing")).textContent).toContain("questions are missing");
    expect(screen.queryAllByTestId("investor-question")).toHaveLength(0);
  });
});
