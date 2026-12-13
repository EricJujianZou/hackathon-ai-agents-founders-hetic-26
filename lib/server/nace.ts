// The 246 three-digit NACE groups of the Eurostat dataset, the founder's search at
// gate 1, and the keyword shortlist that step 1 gives the model.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NaceGroup } from "@/lib/types";

export const SHORTLIST_SIZE = 20;
export const STEM_LENGTH = 5;

let cache: { groups: NaceGroup[]; byCode: Map<string, NaceGroup> } | null = null;

function load() {
  if (!cache) {
    const file = join(process.cwd(), "data", "eurostat", "nace-groups.json");
    const groups = JSON.parse(readFileSync(file, "utf8")) as NaceGroup[];
    cache = { groups, byCode: new Map(groups.map((g) => [g.code, g])) };
  }
  return cache;
}

export function allGroups(): NaceGroup[] {
  return load().groups;
}

export function findGroup(code: string): NaceGroup | undefined {
  return load().byCode.get(code);
}

// "71.1" for "M711".
export function displayCode(code: string): string {
  return `${code.slice(1, 3)}.${code.slice(3)}`;
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9.]+/)
    .filter(Boolean);
}

// Search by code ("M711", "71.1", "711") or by label words: every word of the query
// must start a word of the label. Results stay in code order.
export function searchGroups(q: string): NaceGroup[] {
  const query = q.trim().toLowerCase();
  const groups = allGroups();
  if (!query) return groups;
  const terms = words(query);
  return groups.filter((g) => {
    const code = g.code.toLowerCase();
    if (code.startsWith(query) || g.display.startsWith(query) || code.slice(1).startsWith(query)) {
      return true;
    }
    const labelWords = words(g.label);
    return terms.length > 0 && terms.every((t) => labelWords.some((w) => w.startsWith(t)));
  });
}

// Words that say nothing about the buyer's activity.
const STOP = new Set([
  "about", "after", "again", "against", "also", "and", "based", "being", "between", "business",
  "businesses", "can", "client", "clients", "company", "companies", "customer", "customers", "each",
  "every", "firm", "firms", "for", "from", "have", "help", "helps", "into", "like", "lets", "make",
  "makes", "many", "month", "monthly", "more", "most", "need", "needs", "other", "over", "partner",
  "partners", "per", "plan", "platform", "price", "pricing", "product", "same", "see", "sees",
  "small", "medium", "large", "software", "solution", "some", "such", "team", "teams", "than",
  "that", "their", "them", "then", "there", "these", "they", "this", "those", "through", "tool",
  "tools", "under", "user", "users", "using", "very", "want", "where", "which", "while", "will",
  "with", "without", "year", "yearly", "your", "eur", "euro", "euros", "app", "apps", "online",
  "activities", "activity", "other", "related", "except", "n.e.c", "and", "the",
]);

// Each 5-letter stem with the full words it came from.
function stems(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const w of words(text)) {
    const word = w.replace(/\./g, "");
    if (word.length < 4 || STOP.has(word) || /^\d/.test(word)) continue;
    const stem = word.slice(0, STEM_LENGTH);
    out.set(stem, [...(out.get(stem) ?? []), word]);
  }
  return out;
}

// Two words with the same stem match when their shared start covers at least 70
// percent of the shorter word. "architecture" matches "architectural" and "bakeries"
// matches "bakery", but "architecture" does not match "archives".
const MATCH_SHARE = 0.7;

function sharedStart(x: string, y: string): number {
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return i;
}

function wordsMatch(a: string[], b: string[]): boolean {
  return a.some((x) => b.some((y) => sharedStart(x, y) >= MATCH_SHARE * Math.min(x.length, y.length)));
}

let stemIndex: { stems: Map<string, Map<string, string[]>>; df: Map<string, number> } | null = null;

function index() {
  if (!stemIndex) {
    const byCode = new Map<string, Map<string, string[]>>();
    const df = new Map<string, number>();
    for (const g of allGroups()) {
      const s = stems(g.label);
      byCode.set(g.code, s);
      for (const stem of s.keys()) df.set(stem, (df.get(stem) ?? 0) + 1);
    }
    stemIndex = { stems: byCode, df };
  }
  return stemIndex;
}

export interface Shortlist {
  groups: NaceGroup[]; // at most 20: keyword matches first, then neighbours
  matched: number;     // how many of them matched the description by keyword
}

// Scores each group by the 5-letter stems its label shares with the description,
// where the full words also match (see wordsMatch).
// A stem found in few labels counts more than one found in many. The matches come
// best first, ties in code order. When fewer than 20 match, the list is filled with
// the other groups of the best match's division ("71"), then of its section ("M"),
// in code order, so the model can pick a close group the keywords missed (for the
// sample, 74.1 Specialised design activities). No match gives an empty list.
export function shortlistDetail(description: string): Shortlist {
  const { stems: byCode, df } = index();
  const total = allGroups().length;
  const wanted = stems(description);
  const scored: Array<{ group: NaceGroup; score: number }> = [];
  for (const g of allGroups()) {
    const labelStems = byCode.get(g.code)!;
    let score = 0;
    for (const [s, descWords] of wanted) {
      const labelWords = labelStems.get(s);
      if (labelWords && wordsMatch(descWords, labelWords)) score += Math.log(1 + total / (df.get(s) ?? 1));
    }
    if (score > 0) scored.push({ group: g, score });
  }
  scored.sort((a, b) => b.score - a.score || a.group.code.localeCompare(b.group.code));
  const groups = scored.slice(0, SHORTLIST_SIZE).map((s) => s.group);
  const matched = groups.length;
  if (matched > 0 && matched < SHORTLIST_SIZE) {
    const best = groups[0].code;
    const taken = new Set(groups.map((g) => g.code));
    const division = allGroups().filter((g) => g.code.slice(0, 3) === best.slice(0, 3));
    const section = allGroups().filter((g) => g.code[0] === best[0]);
    for (const g of [...division, ...section]) {
      if (groups.length >= SHORTLIST_SIZE) break;
      if (taken.has(g.code)) continue;
      taken.add(g.code);
      groups.push(g);
    }
  }
  return { groups, matched };
}

export function shortlist(description: string): NaceGroup[] {
  return shortlistDetail(description).groups;
}
