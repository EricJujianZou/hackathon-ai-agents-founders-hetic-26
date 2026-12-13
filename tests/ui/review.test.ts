// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunView } from "@/components/RunView";
import type { Assumption, Run } from "@/lib/types";
import { assumptionReject202, finalize202, getRun200 } from "./contract-examples";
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

const ID = "r7k2m9x4qa";

function withRows(base: Run, patch: Partial<Record<Assumption["key"], Partial<Assumption>>>): Run {
  return fullRun({
    ...base,
    assumptions: base.assumptions.map((a) => ({ ...a, ...(patch[a.key] ?? {}) })),
  });
}

describe("Review screen", () => {
  it("renders counts with tags, three rows, the widest bar and a closed step log", async () => {
    mockFetch((method, path) => (method === "GET" && path === `/api/runs/${ID}` ? { status: 200, body: getRun200 } : undefined));
    render(createElement(RunView, { id: ID, repoUrl: null }));

    expect((await screen.findByTestId("count-total")).textContent).toContain("95,095");
    expect(screen.getByTestId("count-band-10-19").textContent).toContain("2,836");
    expect(screen.getByTestId("count-band-20-49").textContent).toContain("1,433");
    expect(screen.getByTestId("source-link").getAttribute("href")).toContain("ec.europa.eu");
    expect(screen.getByTestId("count-total").textContent).toContain("sbs_sc_ovw, FR, 2024");

    expect(screen.getByTestId("figure-tam").textContent).toContain("19.6M EUR");
    expect(screen.getByTestId("figure-tam").textContent).toContain("95,095 firms x 35% x 49 EUR x 12 = 19,570,551 EUR");

    expect(screen.getAllByTestId("assumption-row")).toHaveLength(3);
    const bars = screen.getAllByTestId("sensitivity-bar");
    expect(bars).toHaveLength(3);
    expect(bars.filter((b) => b.getAttribute("data-widest") === "true")).toHaveLength(1);
    expect(bars[0].getAttribute("data-key")).toBe("capture_share");
    expect(bars[0].style.width).toBe("100%");

    // The widest swing (capture share) carries the highlighter on the slide.
    expect(screen.getByTestId("slide-assumption-capture_share").querySelector("mark")).not.toBeNull();
    expect(screen.getByTestId("slide-assumption-segment_share").querySelector("mark")).toBeNull();
    expect(screen.getByTestId("slide-assumption-segment_share").textContent).toContain("Agent guess");

    const log = screen.getByTestId("step-log") as HTMLDetailsElement;
    expect(log.open).toBe(false);
    expect(log.textContent).toContain("drill");

    expect((screen.getByTestId("export-button") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("status-line").getAttribute("data-active")).toBe("false");
  });

  it("reworks a rejected row while the other rows stay usable", async () => {
    let current: Run = getRun200;
    const reworking = fullRun({
      ...getRun200,
      ...assumptionReject202,
      assumptions: [assumptionReject202.assumptions![0], ...getRun200.assumptions.slice(1)],
    });
    const { calls } = mockFetch((method, path) => {
      if (method === "GET") return { status: 200, body: current };
      if (method === "POST" && path === `/api/runs/${ID}/assumptions/segment_share`) {
        current = reworking;
        return { status: 202, body: reworking };
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(createElement(RunView, { id: ID, repoUrl: null }));

    const row = await screen.findByTestId("assumption-segment_share");
    expect(row.getAttribute("data-revision")).toBe("1");
    await user.click(within(row).getByTestId("reject"));
    await user.type(within(row).getByTestId("reason-input"), "71.1 also counts engineering consultancies, architects are about 37 percent of it");
    await user.click(within(row).getByTestId("send-reject"));

    await waitFor(() => expect(screen.getByTestId("assumption-segment_share").getAttribute("data-status")).toBe("reworking"));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      action: "reject",
      reason: "71.1 also counts engineering consultancies, architects are about 37 percent of it",
    });
    const reworked = screen.getByTestId("assumption-segment_share");
    expect(within(reworked).getByTestId("row-reworking").textContent).toContain("Reworking");
    expect((within(reworked).getByTestId("edit") as HTMLButtonElement).disabled).toBe(true);
    expect(reworked.textContent).toContain("architects are about 37 percent of it");

    const other = screen.getByTestId("assumption-price_per_month");
    expect((within(other).getByTestId("approve") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByTestId("status-line").textContent).toContain("Reworking segment share");
    expect(track).toHaveBeenCalledWith("assumption_reject", { key: "segment_share" });
  });

  it("edits and approves rows, then exports once all are approved", async () => {
    let current: Run = getRun200;
    const { calls } = mockFetch((method, path, body) => {
      if (method === "GET") return { status: 200, body: current };
      const b = body as { action: string; low?: number; base?: number; high?: number };
      if (method === "POST" && path === `/api/runs/${ID}/assumptions/price_per_month` && b.action === "edit") {
        current = withRows(current, {
          price_per_month: { low: b.low!, base: b.base!, high: b.high!, status: "approved", origin: "founder", revision: 2 },
        });
        return { status: 200, body: current };
      }
      if (method === "POST" && path.startsWith(`/api/runs/${ID}/assumptions/`) && b.action === "approve") {
        const key = path.split("/").pop() as Assumption["key"];
        current = withRows(current, { [key]: { status: "approved" } });
        const allApproved = current.assumptions.every((a) => a.status === "approved");
        current = fullRun({ ...current, market: { ...current.market!, allApproved } });
        return { status: 200, body: current };
      }
      if (method === "POST" && path === `/api/runs/${ID}/finalize`) {
        current = fullRun({ ...current, ...finalize202 });
        return { status: 202, body: current };
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(createElement(RunView, { id: ID, repoUrl: null }));

    const price = await screen.findByTestId("assumption-price_per_month");
    await user.click(within(price).getByTestId("edit"));
    const base = within(price).getByTestId("edit-base") as HTMLInputElement;
    expect(base.value).toBe("49");
    await user.clear(base);
    await user.type(base, "59");
    await user.click(within(price).getByTestId("save-edit"));
    await waitFor(() => expect(screen.getByTestId("assumption-price_per_month").getAttribute("data-status")).toBe("approved"));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ action: "edit", low: 39, base: 59, high: 69 });
    expect(screen.getByTestId("slide-assumption-price_per_month").textContent).toContain("Your assumption");

    await user.click(within(screen.getByTestId("assumption-segment_share")).getByTestId("approve"));
    await waitFor(() => expect(screen.getByTestId("assumption-segment_share").getAttribute("data-status")).toBe("approved"));
    expect((screen.getByTestId("export-button") as HTMLButtonElement).disabled).toBe(true);

    await user.click(within(screen.getByTestId("assumption-capture_share")).getByTestId("approve"));
    await waitFor(() => expect((screen.getByTestId("export-button") as HTMLButtonElement).disabled).toBe(false));
    expect(track).toHaveBeenCalledWith("assumption_edit", { key: "price_per_month" });
    expect(track).toHaveBeenCalledWith("assumption_approve", { key: "capture_share" });

    await user.click(screen.getByTestId("export-button"));
    await waitFor(() => expect(screen.getByTestId("status-line").textContent).toContain("Writing investor questions"));
    expect(await screen.findByTestId("slide-tam")).toBeTruthy();
  });

  it("shows a row with no model values as empty, with no sentence and Edit marked", async () => {
    const empty = withRows(getRun200, {
      price_per_month: { origin: "none", low: null, base: null, high: null, reason: null, challenge: null },
    });
    mockFetch((method) => (method === "GET" ? { status: 200, body: empty } : undefined));
    render(createElement(RunView, { id: ID, repoUrl: null }));

    const row = await screen.findByTestId("assumption-price_per_month");
    expect(row.textContent).not.toMatch(/model gave no values|Enter them/);
    expect(row.textContent).not.toContain("EUR");
    expect(row.querySelectorAll("p.message")).toHaveLength(0);
    expect((within(row).getByTestId("approve") as HTMLButtonElement).disabled).toBe(true);
    expect((within(row).getByTestId("reject") as HTMLButtonElement).disabled).toBe(true);
    const edit = within(row).getByTestId("edit") as HTMLButtonElement;
    expect(edit.disabled).toBe(false);
    expect(edit.className).toMatch(/wanted/);
    // A row with values keeps the plain Edit button.
    expect(within(screen.getByTestId("assumption-segment_share")).getByTestId("edit").className).not.toMatch(/wanted/);
  });

  it("keeps Export outside the assumption panel so it can stick on phones", async () => {
    mockFetch((method) => (method === "GET" ? { status: 200, body: getRun200 } : undefined));
    render(createElement(RunView, { id: ID, repoUrl: null }));

    const exportButton = await screen.findByTestId("export-button");
    expect(exportButton.closest("section")).toBeNull();
    expect((exportButton as HTMLButtonElement).disabled).toBe(true);
  });

  it("lists the rows still waiting when export answers 409", async () => {
    const approved = fullRun({
      ...withRows(getRun200, {
        segment_share: { status: "approved" },
        price_per_month: { status: "approved" },
        capture_share: { status: "approved" },
      }),
      market: { ...getRun200.market!, allApproved: true },
    });
    mockFetch((method) =>
      method === "GET"
        ? { status: 200, body: approved }
        : {
            status: 409,
            body: { error: { code: "unapproved", message: "Approve or edit every assumption first", keys: ["segment_share"] } },
          },
    );
    const user = userEvent.setup();
    render(createElement(RunView, { id: ID, repoUrl: null }));

    const exportButton = await screen.findByTestId("export-button");
    await waitFor(() => expect((exportButton as HTMLButtonElement).disabled).toBe(false));
    await user.click(exportButton);
    expect((await screen.findByTestId("export-error")).textContent).toContain("Share of these firms that fit");
  });
});
