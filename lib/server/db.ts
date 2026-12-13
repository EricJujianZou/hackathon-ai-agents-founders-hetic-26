// SQLite storage for runs, model calls, events and the Eurostat cache.
// One connection per process, kept on globalThis so Next.js reloads reuse it.
// The tables are created on first use (ARCH.md ## Data model).
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { dbPath } from "./config";

type DB = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  description TEXT NOT NULL,
  country TEXT NOT NULL,
  drill INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  progress_json TEXT,
  shortlist_json TEXT NOT NULL DEFAULT '[]',
  candidates_json TEXT NOT NULL DEFAULT '[]',
  candidates_origin TEXT NOT NULL DEFAULT 'agent',
  choice_json TEXT,
  counts_json TEXT,
  assumptions_json TEXT NOT NULL DEFAULT '[]',
  result_json TEXT,
  error_json TEXT
);
CREATE TABLE IF NOT EXISTS model_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  step TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  ms INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  error TEXT,
  drill INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS model_calls_run_id ON model_calls(run_id);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  at TEXT NOT NULL,
  step TEXT NOT NULL,
  level TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_run_id ON events(run_id);
CREATE TABLE IF NOT EXISTS eurostat_cache (
  key TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  body TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
`;

const g = globalThis as unknown as { __marketCountDb?: { path: string; db: DB } };

export function db(): DB {
  const path = dbPath();
  if (g.__marketCountDb && g.__marketCountDb.path === path) return g.__marketCountDb.db;
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const conn = new Database(path);
  if (path !== ":memory:") conn.pragma("journal_mode = WAL");
  conn.pragma("busy_timeout = 5000");
  conn.exec(SCHEMA);
  g.__marketCountDb = { path, db: conn };
  return conn;
}
