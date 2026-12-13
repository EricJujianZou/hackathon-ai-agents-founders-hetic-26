// @vitest-environment jsdom
// The loading state before the first GET answers, and the error states.
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RunView } from "@/components/RunView";
import { getRun200 } from "./contract-examples";
import { fullRun, mockFetch } from "./helpers";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) =>
    createElement("a", { href }, children as string),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Run page states", () => {
  it("shows the moving status line while the run loads", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    render(createElement(RunView, { id: "r7k2m9x4qa", repoUrl: null }));

    expect(screen.getByTestId("run-loading").getAttribute("aria-busy")).toBe("true");
    const status = screen.getByTestId("status-line");
    expect(status.getAttribute("data-active")).toBe("true");
    expect(status.textContent).toContain("Loading the run");
  });

  it("shows the server message for an unknown run", async () => {
    mockFetch(() => ({ status: 404, body: { error: { code: "not_found", message: "No run with this id" } } }));
    render(createElement(RunView, { id: "nope", repoUrl: null }));

    expect((await screen.findByTestId("run-error")).textContent).toContain("No run with this id");
    expect(screen.getByText("Start a new run").getAttribute("href")).toBe("/");
    expect(screen.getByTestId("status-line").getAttribute("data-active")).toBe("false");
  });

  it("shows the error of a failed run", async () => {
    const failed = fullRun({
      ...getRun200,
      status: "failed",
      error: { code: "internal", message: "Eurostat and the snapshot both failed for this group." },
    });
    mockFetch(() => ({ status: 200, body: failed }));
    render(createElement(RunView, { id: "r7k2m9x4qa", repoUrl: null }));

    expect((await screen.findByTestId("run-error")).textContent).toContain("Eurostat and the snapshot both failed");
  });
});
