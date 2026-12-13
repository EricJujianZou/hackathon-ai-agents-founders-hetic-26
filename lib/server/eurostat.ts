// Eurostat enterprise counts (dataset sbs_sc_ovw, indicator ENT_NR) for one country
// and one activity group: live API first, a 7-day cache in SQLite, then the bundled
// snapshot when the API is slow or down. Parses JSON-stat 2.0.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CountCell, Counts, RunEvent, SizeBand } from "@/lib/types";
import { COUNTRIES, SIZE_BANDS } from "@/lib/types";
import { eurostatTimeoutMs } from "./config";
import { db } from "./db";
import { findGroup } from "./nace";

export const EUROSTAT_API =
  "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/sbs_sc_ovw";
export const BROWSER_URL =
  "https://ec.europa.eu/eurostat/databrowser/view/sbs_sc_ovw/default/table?lang=en";
const CACHE_DAYS = 7;

export interface JsonStat {
  class?: string;
  updated?: string;
  id: string[];
  size: number[];
  dimension: Record<
    string,
    { category: { index: Record<string, number> | string[]; label?: Record<string, string> } }
  >;
  value: Record<string, number | null> | Array<number | null>;
  status?: Record<string, string> | string[];
  extension?: { status?: { label?: Record<string, string> } };
  snapshotDate?: string;
}

export function apiUrl(geo: string, nace: string, base = EUROSTAT_API): string {
  return `${base}?format=JSON&lang=EN&geo=${encodeURIComponent(geo)}&nace_r2=${encodeURIComponent(nace)}&indic_sbs=ENT_NR`;
}

function categoryIndex(ds: JsonStat, dim: string): Map<string, number> {
  const index = ds.dimension[dim]?.category.index;
  if (!index) return new Map();
  if (Array.isArray(index)) return new Map(index.map((code, i) => [code, i]));
  return new Map(Object.entries(index));
}

function isDataset(x: unknown): x is JsonStat {
  const ds = x as JsonStat;
  return (
    !!ds &&
    typeof ds === "object" &&
    Array.isArray(ds.id) &&
    Array.isArray(ds.size) &&
    !!ds.dimension &&
    ds.value !== undefined
  );
}

// Eurostat writes flags like "e", "|C" or "d|C". Confidential ("C") wins, since it
// is the one that withholds the value.
function normalizeFlag(raw: string | undefined, labels: Record<string, string>) {
  if (!raw) return { flag: null, flagLabel: null, confidential: false };
  const parts = raw.split("|").filter(Boolean);
  const labelParts = (labels[raw] ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  const confidential = parts.includes("C");
  return {
    flag: confidential ? "C" : (parts[0] ?? null),
    flagLabel: labelParts.length ? labelParts.join("; ") : confidential ? "confidential" : null,
    confidential,
  };
}

// Reads one cell; the dimensions not given (freq, indic_sbs) take their first category.
function cell(ds: JsonStat, coords: Record<string, string>): { value: number | null; status?: string } | null {
  let flat = 0;
  for (let i = 0; i < ds.id.length; i++) {
    const dim = ds.id[i];
    const idx = categoryIndex(ds, dim);
    const pos = coords[dim] !== undefined ? idx.get(coords[dim]) : 0;
    if (pos === undefined) return null;
    let stride = 1;
    for (let j = i + 1; j < ds.size.length; j++) stride *= ds.size[j];
    flat += pos * stride;
  }
  const v = Array.isArray(ds.value) ? ds.value[flat] : ds.value[String(flat)];
  const s = ds.status
    ? Array.isArray(ds.status)
      ? ds.status[flat]
      : ds.status[String(flat)]
    : undefined;
  return { value: typeof v === "number" ? v : null, status: s ?? undefined };
}

export interface ParsedCounts {
  year: number;
  total: CountCell;
  bands: CountCell[];
  updated: string;
}

// Picks the latest year with a TOTAL value for the geo and group; the bands use the
// same year. A band with no value or a confidential flag is withheld (value null).
export function parseCounts(
  ds: JsonStat,
  geo: string,
  nace: string,
  bands: SizeBand[],
): ParsedCounts | null {
  if (!categoryIndex(ds, "geo").has(geo) || !categoryIndex(ds, "nace_r2").has(nace)) return null;
  const labels = ds.extension?.status?.label ?? {};
  const years = [...categoryIndex(ds, "time").keys()].sort().reverse();
  const read = (band: SizeBand | "TOTAL", time: string): CountCell => {
    const c = cell(ds, { geo, nace_r2: nace, size_emp: band, time, indic_sbs: "ENT_NR" });
    const f = normalizeFlag(c?.status, labels);
    const value = c && c.value !== null && !f.confidential ? c.value : null;
    return { band, value, flag: f.flag, flagLabel: f.flagLabel };
  };
  for (const time of years) {
    const total = read("TOTAL", time);
    if (total.value === null) continue;
    const ordered = SIZE_BANDS.map((b) => b.code).filter((b) => bands.includes(b));
    return {
      year: Number(time),
      total,
      bands: ordered.map((b) => read(b, time)),
      updated: ds.updated ?? "",
    };
  }
  return null;
}

let snapshotCache: JsonStat | null = null;

export function loadSnapshot(): JsonStat {
  if (!snapshotCache) {
    const file = join(process.cwd(), "data", "eurostat", "sbs_sc_ovw-ENT_NR.json");
    snapshotCache = JSON.parse(readFileSync(file, "utf8")) as JsonStat;
  }
  return snapshotCache;
}

export function countryLabel(geo: string): string {
  return COUNTRIES.find((c) => c.code === geo)?.label ?? geo;
}

function buildCounts(
  parsed: ParsedCounts,
  geo: string,
  nace: string,
  origin: "live" | "snapshot",
  snapshotDate: string | null,
): Counts {
  const group = findGroup(nace)!;
  const withheldBands = parsed.bands.filter((b) => b.value === null).map((b) => b.band as SizeBand);
  const bandsSum = parsed.bands.reduce((sum, b) => sum + (b.value ?? 0), 0);
  return {
    group,
    geo,
    geoLabel: countryLabel(geo),
    total: parsed.total,
    bands: parsed.bands,
    bandsSum,
    withheldBands,
    source: {
      dataset: "sbs_sc_ovw",
      indicator: "ENT_NR",
      geo,
      nace,
      year: parsed.year,
      apiUrl: apiUrl(geo, nace),
      browserUrl: BROWSER_URL,
      updated: parsed.updated,
      origin,
      snapshotDate,
    },
  };
}

export interface CountsOutcome {
  counts: Counts | null; // null when Eurostat has no total for this group and country
  event: Pick<RunEvent, "level" | "text">;
}

export interface CountsOptions {
  baseUrl?: string;   // the API address; tests point it at a port that refuses
  timeoutMs?: number; // defaults to EUROSTAT_TIMEOUT_MS
  useCache?: boolean; // defaults to true
}

function seconds(ms: number): string {
  return (ms / 1000).toFixed(1);
}

export async function getCounts(
  geo: string,
  nace: string,
  bands: SizeBand[],
  options: CountsOptions = {},
): Promise<CountsOutcome> {
  const timeoutMs = options.timeoutMs ?? eurostatTimeoutMs();
  const url = apiUrl(geo, nace, options.baseUrl);
  const key = `sbs_sc_ovw|${geo}|${nace}`;
  const display = findGroup(nace)?.display ?? nace;
  const noData: CountsOutcome = {
    counts: null,
    event: {
      level: "error",
      text: `Eurostat has no enterprise count for ${display} in ${countryLabel(geo)}. Pick another activity group.`,
    },
  };

  if (options.useCache !== false) {
    const row = db()
      .prepare("SELECT body, fetched_at FROM eurostat_cache WHERE key = ?")
      .get(key) as { body: string; fetched_at: string } | undefined;
    if (row && Date.now() - Date.parse(row.fetched_at) < CACHE_DAYS * 86_400_000) {
      const parsed = parseCounts(JSON.parse(row.body) as JsonStat, geo, nace, bands);
      if (parsed) {
        return {
          counts: buildCounts(parsed, geo, nace, "live", null),
          event: {
            level: "info",
            text: `Eurostat answer reused from ${row.fetched_at.slice(0, 10)}; latest year with a total is ${parsed.year}`,
          },
        };
      }
    }
  }

  const started = Date.now();
  let problem: string;
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) {
      const body = (await res.json()) as unknown;
      if (isDataset(body)) {
        const ms = Date.now() - started;
        if (options.useCache !== false) {
          db()
            .prepare(
              "INSERT OR REPLACE INTO eurostat_cache (key, url, body, fetched_at) VALUES (?, ?, ?, ?)",
            )
            .run(key, url, JSON.stringify(body), new Date().toISOString());
        }
        const parsed = parseCounts(body, geo, nace, bands);
        if (!parsed) return noData;
        return {
          counts: buildCounts(parsed, geo, nace, "live", null),
          event: {
            level: "info",
            text: `Eurostat answered in ${seconds(ms)} s; latest year with a total is ${parsed.year}`,
          },
        };
      }
      problem = "Eurostat answered with no dataset";
    } else {
      problem = `Eurostat answered HTTP ${res.status}`;
    }
  } catch (err) {
    const name = (err as Error)?.name;
    problem =
      name === "TimeoutError" || name === "AbortError"
        ? `Eurostat did not answer in ${seconds(timeoutMs).replace(/\.0$/, "")} s`
        : "Eurostat could not be reached";
  }

  const snap = loadSnapshot();
  const snapshotDate = snap.snapshotDate ?? null;
  const parsed = parseCounts(snap, geo, nace, bands);
  if (!parsed) return noData;
  return {
    counts: buildCounts(parsed, geo, nace, "snapshot", snapshotDate),
    event: {
      level: "warn",
      text: `${problem}; using the snapshot of ${snapshotDate ?? "the bundled file"}`,
    },
  };
}
