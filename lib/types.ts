// lib/types.ts
// Shared request and response types for Market Count.
// Written by the scaffolder from ARCH.md. Only the integrator changes it.

export type Provider = "ollama" | "groq";

// Non-overlapping Eurostat size bands (persons employed). "0-9" is left out
// because it overlaps "0_1" and "2-9".
export type SizeBand = "0_1" | "2-9" | "10-19" | "20-49" | "50-249" | "GE250";

export const SIZE_BANDS: ReadonlyArray<{ code: SizeBand; label: string }> = [
  { code: "0_1", label: "0 to 1" },
  { code: "2-9", label: "2 to 9" },
  { code: "10-19", label: "10 to 19" },
  { code: "20-49", label: "20 to 49" },
  { code: "50-249", label: "50 to 249" },
  { code: "GE250", label: "250 or more" },
];

// Eurostat geo codes offered in the country select. Greece is "EL" in Eurostat.
export const COUNTRIES: ReadonlyArray<{ code: string; label: string }> = [
  { code: "EU27_2020", label: "European Union (27)" },
  { code: "AT", label: "Austria" }, { code: "BE", label: "Belgium" },
  { code: "BG", label: "Bulgaria" }, { code: "HR", label: "Croatia" },
  { code: "CY", label: "Cyprus" }, { code: "CZ", label: "Czechia" },
  { code: "DK", label: "Denmark" }, { code: "EE", label: "Estonia" },
  { code: "FI", label: "Finland" }, { code: "FR", label: "France" },
  { code: "DE", label: "Germany" }, { code: "EL", label: "Greece" },
  { code: "HU", label: "Hungary" }, { code: "IS", label: "Iceland" },
  { code: "IE", label: "Ireland" }, { code: "IT", label: "Italy" },
  { code: "LV", label: "Latvia" }, { code: "LT", label: "Lithuania" },
  { code: "LU", label: "Luxembourg" }, { code: "MT", label: "Malta" },
  { code: "NL", label: "Netherlands" }, { code: "NO", label: "Norway" },
  { code: "PL", label: "Poland" }, { code: "PT", label: "Portugal" },
  { code: "RO", label: "Romania" }, { code: "SK", label: "Slovakia" },
  { code: "SI", label: "Slovenia" }, { code: "ES", label: "Spain" },
  { code: "SE", label: "Sweden" }, { code: "CH", label: "Switzerland" },
];

// The preloaded sample on the Describe screen. Synthetic product, no real company.
export const SAMPLE = {
  description:
    "Project tracking and timesheet software for small architecture firms. Partners see hours against fee stages for each project and bill clients from the same tool. Price: 49 EUR per firm per month.",
  country: "FR",
} as const;

export type RunStatus =
  | "classifying"   // step 1 running: shortlist + model picks
  | "pick_activity" // gate 1: waiting for the founder
  | "fetching"      // step 2 running: Eurostat counts
  | "drafting"      // step 3 running: model drafts assumptions
  | "review"        // gate 2: waiting for the founder (a rework may be running, see progress)
  | "finalizing"    // step 5 running: investor questions
  | "done"
  | "failed";       // unrecoverable, see error

export type StepName = "classify" | "fetch" | "draft" | "rework" | "questions";

export interface Progress {
  step: StepName;
  label: string;          // "Matching activity codes", "Fetching Eurostat counts", "Drafting assumptions", "Reworking segment share", "Writing investor questions"
  attempt: number;        // 1-based attempt of the current model call, 1 for fetch
  maxAttempts: number;    // 3 for model calls, 1 for fetch
  startedAt: string;      // ISO time the step started; the UI shows elapsed seconds from it
  queuedBehind: number;   // model jobs of other runs ahead of this one, 0 when running
}

export interface NaceGroup {
  code: string;    // Eurostat code without dot, "M711"
  display: string; // "71.1"
  label: string;   // official Eurostat label
}

export interface ActivityCandidate extends NaceGroup {
  rank: 1 | 2 | 3;
  reason: string;  // the model's one-sentence reason
}

export interface ActivityChoice {
  nace: string;        // "M711"
  bands: SizeBand[];   // at least one
}

export interface CountCell {
  band: SizeBand | "TOTAL";
  value: number | null;      // null when Eurostat withholds it or has no value
  flag: string | null;       // Eurostat status flag: "e", "u", "d", "b", "C" or null
  flagLabel: string | null;  // Eurostat's label for the flag, for example "estimated" or "confidential"
}

export interface CountSource {
  dataset: "sbs_sc_ovw";
  indicator: "ENT_NR";
  geo: string;              // "FR"
  nace: string;             // "M711"
  year: number;             // latest year with a TOTAL value for this geo and group
  apiUrl: string;           // the Eurostat API request
  browserUrl: string;       // the Eurostat data browser page a person can open
  updated: string;          // dataset update time given by Eurostat
  origin: "live" | "snapshot";
  snapshotDate: string | null; // "2026-12-13" when origin is "snapshot"
}

export interface Counts {
  group: NaceGroup;
  geo: string;
  geoLabel: string;
  total: CountCell;          // all enterprises in the group and country
  bands: CountCell[];        // one per band the founder ticked, in SIZE_BANDS order
  bandsSum: number;          // sum of the non-null band values
  withheldBands: SizeBand[]; // ticked bands with value null; SAM leaves them out
  source: CountSource;
}

export type AssumptionKey = "segment_share" | "price_per_month" | "capture_share";
export type AssumptionUnit = "percent" | "eur_per_month";
export type AssumptionStatus = "pending" | "reworking" | "approved";
// agent: drafted by the model; founder: values typed by the founder;
// none: the model failed and the founder must fill the row
export type AssumptionOrigin = "agent" | "founder" | "none";

export interface Assumption {
  key: AssumptionKey;
  label: string;            // "Share of these firms that fit", "Price per firm per month", "Share of SAM won in 3 years"
  unit: AssumptionUnit;     // percent values are 0 to 100, so 35 means 35 percent
  low: number | null;
  base: number | null;
  high: number | null;
  reason: string | null;    // the model's reason, or the founder's note on an edit
  challenge: string | null; // the question the agent asks the founder to check before approving
  status: AssumptionStatus;
  origin: AssumptionOrigin;
  revision: number;         // 1 for the first draft, plus 1 per rework or edit
  rejections: Array<{ reason: string; at: string }>;
}

export interface MarketFigure {
  low: number;  // every assumption at low
  base: number;
  high: number; // every assumption at high
}

export interface SensitivityBar {
  key: AssumptionKey;
  label: string;
  somAtLow: number;   // SOM with this assumption at low and the others at base
  somAtHigh: number;  // SOM with this assumption at high and the others at base
  swing: number;      // somAtHigh - somAtLow
  widest: boolean;    // true for the bar with the largest swing
}

// All figures in EUR per year, rounded to whole euros by the server.
// TAM = total firms x segment share x price x 12
// SAM = firms in the ticked bands x segment share x price x 12
// SOM = SAM x capture share
export interface Market {
  currency: "EUR";
  tam: MarketFigure;
  sam: MarketFigure;
  som: MarketFigure;
  formula: { tam: string; sam: string; som: string }; // base case with the numbers filled in
  sensitivity: SensitivityBar[];                     // sorted by swing, largest first
  allApproved: boolean;
}

export interface ModelCall {
  id: number;
  step: StepName;
  attempt: number;
  provider: Provider;
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
  ms: number;
  ok: boolean;
  error: string | null; // "schema: assumptions.1.base: expected number", "check: a number in reason is not in the input", "timeout after 240000 ms"
  drill: boolean;       // true when the answer was cut on purpose before the check
  at: string;
}

export interface RunEvent {
  at: string;
  step: StepName | "gate1" | "gate2";
  level: "info" | "warn" | "error";
  text: string; // "Eurostat did not answer in 8 s; using the snapshot of 2026-12-13"
}

export interface RunStats {
  provider: Provider;
  model: string;
  modelCalls: number;          // attempts included
  promptTokens: number;
  completionTokens: number;
  modelSeconds: number;        // sum of model call time
  wallSeconds: number;         // createdAt to finishedAt, or to now while running
  handMinutes: number | null;  // HAND_MINUTES from the Time-Saved Report, null hides it
}

export interface InvestorQuestion {
  question: string;
  target: AssumptionKey | "data"; // the assumption it attacks, or "data" for a count limitation
  why: string;
}

export interface SlideResult {
  finalizedAt: string;
  questions: InvestorQuestion[];  // [] when the model failed
  questionsMissing: boolean;      // true when the model failed after 3 attempts
  sources: Array<{ label: string; url: string }>;
  markdown: string;               // the whole slide as Markdown, for Copy
}

export interface Run {
  id: string;
  createdAt: string;
  finishedAt: string | null;
  description: string;
  country: string;
  countryLabel: string;
  drill: boolean;
  status: RunStatus;
  progress: Progress | null;      // null while waiting on the founder, done or failed
  shortlist: NaceGroup[];         // keyword shortlist from code, at most 20
  candidates: ActivityCandidate[]; // the model's top 3, or the top 3 of the shortlist when the model failed
  candidatesOrigin: "agent" | "keyword";
  choice: ActivityChoice | null;
  counts: Counts | null;
  assumptions: Assumption[];      // [] until drafting ends, then always 3 in key order
  market: Market | null;          // null until all three assumptions have values
  result: SlideResult | null;     // set when status is "done"
  calls: ModelCall[];
  events: RunEvent[];
  stats: RunStats;
  error: ApiError | null;         // set when status is "failed"
}

// Requests
export interface CreateRunRequest {
  description: string; // 20 to 1200 characters
  country: string;     // a code from COUNTRIES
  drill?: boolean;     // true from the page URL ?drill=1; cuts the first draft answer before the check
}

export type ActivityRequest = ActivityChoice;

export type AssumptionAction =
  | { action: "approve" }
  | { action: "edit"; low: number; base: number; high: number; note?: string }
  | { action: "reject"; reason: string }; // reason 5 to 300 characters

export type FinalizeRequest = Record<string, never>;

// Responses
export interface HealthResponse { ok: true }
export interface NaceSearchResponse { groups: NaceGroup[] }
export type RunResponse = Run;

export type ApiErrorCode =
  | "invalid_input"
  | "not_found"
  | "wrong_state"
  | "unapproved"
  | "busy"
  | "internal";

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  keys?: AssumptionKey[]; // for "unapproved": the rows still waiting
}

export interface ApiErrorBody { error: ApiError }
