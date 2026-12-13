// The one model client. Calls Ollama's native REST API (default) or Groq's free tier
// with plain fetch; no model SDK is installed, and the only key read is GROQ_API_KEY.
// Every call asks for JSON that matches a JSON schema.
import type { Provider } from "@/lib/types";
import {
  GROQ_TIMEOUT_MS,
  GROQ_URL,
  OLLAMA_TIMEOUT_MS,
  groqKey,
  groqModel,
  modelName,
  ollamaHost,
  ollamaModel,
  provider,
} from "./config";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ModelRequest {
  messages: ChatMessage[];
  schema: Record<string, unknown>; // JSON schema of the answer
  schemaName: string;
  temperature: number;
}

export interface ModelReply {
  content: string;
  promptTokens: number | null;
  completionTokens: number | null;
  ms: number;
  provider: Provider;
  model: string;
}

// A call that returned no usable answer: timeout, HTTP error, no network.
export class ModelError extends Error {
  constructor(
    message: string,
    public ms: number,
    public provider: Provider,
    public model: string,
    public retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = "ModelError";
  }
}

export type ModelFn = (req: ModelRequest) => Promise<ModelReply>;

export function llmConfig(): { provider: Provider; model: string } {
  return { provider: provider(), model: modelName() };
}

function isTimeout(err: unknown): boolean {
  const name = (err as Error)?.name;
  return name === "TimeoutError" || name === "AbortError";
}

async function errorText(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as { error?: string | { message?: string } };
    const e = parsed.error;
    const msg = typeof e === "string" ? e : e?.message;
    if (msg) return `HTTP ${res.status}: ${msg.slice(0, 200)}`;
  } catch {
    // not JSON
  }
  return `HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`;
}

async function callOllama(req: ModelRequest): Promise<ModelReply> {
  const model = ollamaModel();
  const started = Date.now();
  const fail = (msg: string) => new ModelError(msg, Date.now() - started, "ollama", model);
  let res: Response;
  try {
    res = await fetch(`${ollamaHost()}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages: req.messages,
        format: req.schema,
        stream: false,
        keep_alive: "24h",
        options: { temperature: req.temperature, num_ctx: 4096, num_predict: 600 },
      }),
      signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
    });
  } catch (err) {
    throw fail(isTimeout(err) ? `timeout after ${OLLAMA_TIMEOUT_MS} ms` : `Ollama could not be reached at ${ollamaHost()}`);
  }
  if (!res.ok) throw fail(await errorText(res));
  let data: { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number };
  try {
    data = await res.json();
  } catch (err) {
    throw fail(isTimeout(err) ? `timeout after ${OLLAMA_TIMEOUT_MS} ms` : "Ollama answered with no JSON");
  }
  return {
    content: data.message?.content ?? "",
    promptTokens: typeof data.prompt_eval_count === "number" ? data.prompt_eval_count : null,
    completionTokens: typeof data.eval_count === "number" ? data.eval_count : null,
    ms: Date.now() - started,
    provider: "ollama",
    model,
  };
}

// Groq's strict mode takes a smaller subset of JSON schema; the code checks the
// dropped limits after the answer arrives.
function groqSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(groqSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (["$schema", "minItems", "maxItems", "minLength", "maxLength", "minimum", "maximum", "pattern"].includes(k)) continue;
    out[k] = groqSchema(v);
  }
  return out;
}

async function callGroq(req: ModelRequest): Promise<ModelReply> {
  const model = groqModel();
  const started = Date.now();
  const key = groqKey();
  const fail = (msg: string, retryAfterMs: number | null = null) =>
    new ModelError(msg, Date.now() - started, "groq", model, retryAfterMs);
  if (!key) throw fail("GROQ_API_KEY is not set");
  let res: Response;
  try {
    res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: req.messages,
        temperature: req.temperature,
        max_completion_tokens: 800,
        response_format: {
          type: "json_schema",
          json_schema: { name: req.schemaName, strict: true, schema: groqSchema(req.schema) },
        },
      }),
      signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
    });
  } catch (err) {
    throw fail(isTimeout(err) ? `timeout after ${GROQ_TIMEOUT_MS} ms` : "Groq could not be reached");
  }
  if (res.status === 429) {
    const seconds = Number(res.headers.get("retry-after"));
    throw fail(await errorText(res), Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000);
  }
  if (!res.ok) throw fail(await errorText(res));
  let data: {
    choices?: Array<{ message?: { content?: string | null } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  try {
    data = await res.json();
  } catch (err) {
    throw fail(isTimeout(err) ? `timeout after ${GROQ_TIMEOUT_MS} ms` : "Groq answered with no JSON");
  }
  return {
    content: data.choices?.[0]?.message?.content ?? "",
    promptTokens: data.usage?.prompt_tokens ?? null,
    completionTokens: data.usage?.completion_tokens ?? null,
    ms: Date.now() - started,
    provider: "groq",
    model,
  };
}

export const chat: ModelFn = (req) => (provider() === "groq" ? callGroq(req) : callOllama(req));

// Loads the model into memory at server start so the first run does not wait for it.
export async function warmUp(): Promise<void> {
  if (provider() !== "ollama") return;
  try {
    const res = await fetch(`${ollamaHost()}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: ollamaModel(), keep_alive: "24h" }),
      signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
    });
    console.log(`model warm-up: ${ollamaModel()} answered HTTP ${res.status}`);
  } catch (err) {
    console.warn(`model warm-up failed: ${(err as Error).message}`);
  }
}
