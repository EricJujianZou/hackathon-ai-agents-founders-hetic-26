// Typed fetch helpers for every endpoint in ARCH.md ## API contract.
// Each helper returns the parsed body on success, or the contract's ApiError
// on failure, so a screen can print error.message next to the button.
import type {
  ActivityRequest,
  ApiError,
  ApiErrorBody,
  AssumptionAction,
  AssumptionKey,
  CreateRunRequest,
  NaceSearchResponse,
  Run,
} from "@/lib/types";

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: ApiError };

const NETWORK_ERROR: ApiError = {
  code: "internal",
  message: "The server did not answer. Check your connection and try again.",
};

function isErrorBody(body: unknown): body is ApiErrorBody {
  return (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof (body as ApiErrorBody).error?.message === "string"
  );
}

async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: init?.body ? { "content-type": "application/json" } : undefined,
      cache: "no-store",
    });
  } catch {
    return { ok: false, status: 0, error: NETWORK_ERROR };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.ok && body !== null && !isErrorBody(body)) {
    return { ok: true, status: res.status, data: body as T };
  }
  if (isErrorBody(body)) return { ok: false, status: res.status, error: body.error };
  return {
    ok: false,
    status: res.status,
    error: { code: "internal", message: `The server answered ${res.status}. Try again in a moment.` },
  };
}

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export function createRun(body: CreateRunRequest): Promise<ApiResult<Run>> {
  return call<Run>("/api/runs", post(body));
}

export function getRun(id: string): Promise<ApiResult<Run>> {
  return call<Run>(`/api/runs/${encodeURIComponent(id)}`);
}

export function searchNace(q: string): Promise<ApiResult<NaceSearchResponse>> {
  return call<NaceSearchResponse>(`/api/nace?q=${encodeURIComponent(q)}`);
}

export function pickActivity(id: string, body: ActivityRequest): Promise<ApiResult<Run>> {
  return call<Run>(`/api/runs/${encodeURIComponent(id)}/activity`, post(body));
}

export function actOnAssumption(
  id: string,
  key: AssumptionKey,
  body: AssumptionAction,
): Promise<ApiResult<Run>> {
  return call<Run>(`/api/runs/${encodeURIComponent(id)}/assumptions/${key}`, post(body));
}

export function finalizeRun(id: string): Promise<ApiResult<Run>> {
  return call<Run>(`/api/runs/${encodeURIComponent(id)}/finalize`, post({}));
}
