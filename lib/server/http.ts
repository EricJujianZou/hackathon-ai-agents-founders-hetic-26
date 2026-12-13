// JSON responses and errors for the route handlers. Every error uses ApiErrorBody.
import type { ApiErrorBody, ApiErrorCode, AssumptionKey } from "@/lib/types";

export class ApiFailure extends Error {
  constructor(
    public status: number,
    public code: ApiErrorCode,
    message: string,
    public keys?: AssumptionKey[],
  ) {
    super(message);
    this.name = "ApiFailure";
  }
}

export function errorResponse(status: number, code: ApiErrorCode, message: string, keys?: AssumptionKey[]): Response {
  const body: ApiErrorBody = { error: keys ? { code, message, keys } : { code, message } };
  return Response.json(body, { status });
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

export async function handle(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiFailure) return errorResponse(err.status, err.code, err.message, err.keys);
    console.error("route failed:", err);
    return errorResponse(500, "internal", "Something went wrong on the server. Try again.");
  }
}

export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiFailure(400, "invalid_input", "The request body is not valid JSON");
  }
}

export function isObject(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
