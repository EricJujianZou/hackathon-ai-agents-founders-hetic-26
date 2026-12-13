#!/usr/bin/env node
// Builds the bundled Eurostat snapshot and the list of activity groups.
// Run once by hand (node scripts/build-snapshot.mjs) and commit both files.
// The app never runs this script; it reads the two files at runtime.
//
// Writes:
//   data/eurostat/sbs_sc_ovw-ENT_NR.json  the JSON-stat 2.0 answer for every country and
//                                          group since 2023, plus "snapshotDate"
//   data/eurostat/nace-groups.json        the three-digit NACE groups (codes ^[A-Z][0-9]{3}$)
//                                          as { code, display, label }, in code order

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const URL_ALL =
  "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/sbs_sc_ovw?format=JSON&lang=EN&indic_sbs=ENT_NR&sinceTimePeriod=2023";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "data", "eurostat");

const res = await fetch(URL_ALL, { signal: AbortSignal.timeout(120_000) });
if (!res.ok) {
  console.error(`Eurostat answered HTTP ${res.status}`);
  process.exit(1);
}
const body = await res.json();
if (body.class !== "dataset" || !Array.isArray(body.id)) {
  console.error("Eurostat did not answer with a JSON-stat dataset");
  process.exit(1);
}

const snapshotDate = new Date().toISOString().slice(0, 10);
body.snapshotDate = snapshotDate;

const labels = body.dimension.nace_r2.category.label;
const groups = Object.keys(labels)
  .filter((code) => /^[A-Z][0-9]{3}$/.test(code))
  .sort()
  .map((code) => ({
    code,
    display: `${code.slice(1, 3)}.${code.slice(3)}`,
    label: labels[code],
  }));

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "sbs_sc_ovw-ENT_NR.json"), JSON.stringify(body));
writeFileSync(join(outDir, "nace-groups.json"), JSON.stringify(groups, null, 1) + "\n");

console.log(
  `snapshot ${snapshotDate}: ${groups.length} groups, dataset updated ${body.updated}, ` +
    `${Object.keys(body.value).length} values`,
);
