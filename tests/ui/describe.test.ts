// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DescribeForm } from "@/components/DescribeForm";
import { peekRun } from "@/lib/client/runCache";
import { SAMPLE } from "@/lib/types";
import { createRun202 } from "./contract-examples";
import { mockFetch } from "./helpers";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
});

describe("Describe screen", () => {
  it("starts a run from the sample and routes to the run page", async () => {
    const { calls } = mockFetch((method, path) =>
      method === "POST" && path === "/api/runs" ? { status: 202, body: createRun202 } : undefined,
    );
    render(createElement(DescribeForm, { drill: true }));

    expect((screen.getByTestId("description-input") as HTMLTextAreaElement).value).toBe(SAMPLE.description);
    expect((screen.getByTestId("country-select") as HTMLSelectElement).value).toBe("FR");

    await userEvent.click(screen.getByTestId("start-button"));

    expect(screen.getByTestId("status-line").textContent).toContain("Matching activity codes");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/runs/r7k2m9x4qa"));
    expect(calls[0]).toEqual({
      method: "POST",
      path: "/api/runs",
      body: { description: SAMPLE.description, country: "FR", drill: true },
    });
    expect(peekRun("r7k2m9x4qa")?.status).toBe("classifying");
  });

  it("shows the API error next to the button and enables Start again", async () => {
    mockFetch(() => ({
      status: 400,
      body: { error: { code: "invalid_input", message: "Describe the product in at least 20 characters." } },
    }));
    render(createElement(DescribeForm, { drill: false }));

    const description = screen.getByTestId("description-input");
    await userEvent.clear(description);
    await userEvent.type(description, "Too short");
    await userEvent.click(screen.getByTestId("start-button"));

    expect((await screen.findByRole("alert")).textContent).toContain("Describe the product in at least 20 characters.");
    expect((screen.getByTestId("start-button") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByTestId("status-line").getAttribute("data-active")).toBe("false");
    expect(push).not.toHaveBeenCalled();
  });
});
