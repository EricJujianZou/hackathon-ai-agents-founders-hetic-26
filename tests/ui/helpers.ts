// Shared helpers for the UI tests: a fetch mock that answers with the ARCH.md
// contract examples, and full Run objects built from the shortened examples.
import { vi } from "vitest";
import type { Run } from "@/lib/types";
import { getRun200 } from "./contract-examples";

export interface MockReply {
  status: number;
  body: unknown;
}

export type Route = (method: string, path: string, body: unknown) => MockReply | undefined;

export interface FetchCall {
  method: string;
  path: string;
  body: unknown;
}

/** Replaces global fetch. Each request goes to `route`; the calls are recorded. */
export function mockFetch(route: Route): { calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    calls.push({ method, path: url, body });
    const reply = route(method, url, body) ?? { status: 404, body: { error: { code: "not_found", message: "No route in the test." } } };
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fn);
  return { calls };
}

/** A full Run: the gate 2 example with the fields of a shortened example on top. */
export function fullRun(patch: Partial<Run> = {}): Run {
  return structuredClone({ ...getRun200, ...patch });
}
