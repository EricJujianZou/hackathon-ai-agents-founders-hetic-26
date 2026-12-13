// Reads the server settings from process.env, with the defaults from ARCH.md ## Env vars.
// Read on every call, so a test or a restart with a new .env takes effect at once.
import type { Provider } from "@/lib/types";

export const DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434";
export const DEFAULT_OLLAMA_MODEL = "qwen3:4b-instruct-2507-q4_K_M";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export const OLLAMA_TIMEOUT_MS = 240_000;
export const GROQ_TIMEOUT_MS = 30_000;
export const GROQ_MAX_RETRY_WAIT_MS = 10_000;
export const DEFAULT_EUROSTAT_TIMEOUT_MS = 8_000;

function env(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value.trim() === "" ? undefined : value.trim();
}

export function provider(): Provider {
  return env("LLM_PROVIDER") === "groq" ? "groq" : "ollama";
}

// OLLAMA_HOST may be given as "127.0.0.1:11434" (Ollama's own form) or as a URL.
export function ollamaHost(): string {
  const raw = env("OLLAMA_HOST") ?? DEFAULT_OLLAMA_HOST;
  const withScheme = /^https?:\/\//.test(raw) ? raw : `http://${raw}`;
  return withScheme.replace(/\/+$/, "");
}

export function ollamaModel(): string {
  return env("OLLAMA_MODEL") ?? DEFAULT_OLLAMA_MODEL;
}

export function groqModel(): string {
  return env("GROQ_MODEL") ?? DEFAULT_GROQ_MODEL;
}

export function groqKey(): string | undefined {
  return env("GROQ_API_KEY");
}

export function modelName(): string {
  return provider() === "groq" ? groqModel() : ollamaModel();
}

export function eurostatTimeoutMs(): number {
  const n = Number(env("EUROSTAT_TIMEOUT_MS"));
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_EUROSTAT_TIMEOUT_MS;
}

// Minutes the market slide takes by hand (Time-Saved Report). null hides the comparison.
export function handMinutes(): number | null {
  const raw = env("HAND_MINUTES");
  if (raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// SQLite file. DB_PATH is for tests (":memory:"); the app uses data/app.db.
export function dbPath(): string {
  return env("DB_PATH") ?? `${process.cwd()}/data/app.db`;
}
