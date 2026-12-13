#!/usr/bin/env node
// Live smoke test: runs the sample demo story end to end against a running server
// (real model, real Eurostat or its snapshot) and prints the model calls, tokens and
// seconds per step. The qa-tester uses it to time the agent side.
//
//   PORT=3000 npm run smoke            # server on 127.0.0.1:3000
//   BASE_URL=https://host npm run smoke
//   DRILL=0 npm run smoke              # without the cut-answer drill
//
// Each step may take minutes on a CPU; SMOKE_STEP_SECONDS (default 900) caps one step.

const BASE = (process.env.BASE_URL ?? `http://127.0.0.1:${process.env.PORT ?? 3000}`).replace(/\/$/, "");
const STEP_MS = Number(process.env.SMOKE_STEP_SECONDS ?? 900) * 1000;
const DRILL = process.env.DRILL !== "0";

// The sample of lib/types.ts (SAMPLE) and of the demo story.
const SAMPLE = {
  description:
    "Project tracking and timesheet software for small architecture firms. Partners see hours against fee stages for each project and bill clients from the same tool. Price: 49 EUR per firm per month.",
  country: "FR",
};
const CHOICE = { nace: "M711", bands: ["10-19", "20-49"] };
const REJECT_REASON = "71.1 also counts engineering consultancies, architects are about 37 percent of it";
const PRICE_EDIT = { action: "edit", low: 49, base: 59, high: 79, note: "Firms of 20 to 49 people pay the higher plan" };
const FALLBACK_VALUES = { segment_share: [20, 30, 40], capture_share: [2, 5, 10] };

const started = Date.now();
const clock = () => `${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s`;
const log = (text) => console.log(`${clock()}  ${text}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (n) => (n === null || n === undefined ? "-" : Number(n).toLocaleString("en-US"));

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} answered ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

// Polls the run every second until no step runs, and logs each change of progress.
async function waitIdle(id, what) {
  const t0 = Date.now();
  let last = "";
  for (;;) {
    const run = await call("GET", `/api/runs/${id}`);
    const p = run.progress;
    const line = p
      ? `${p.label}, attempt ${p.attempt} of ${p.maxAttempts}${p.queuedBehind ? `, ${p.queuedBehind} jobs ahead` : ""}`
      : `status ${run.status}`;
    if (line !== last) {
      log(`  ${line}`);
      last = line;
    }
    if (!p && !["classifying", "fetching", "drafting", "finalizing"].includes(run.status)) {
      log(`  ${what} took ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      return run;
    }
    if (Date.now() - t0 > STEP_MS) throw new Error(`${what} did not end in ${STEP_MS / 1000} s`);
    await sleep(1000);
  }
}

function expectStatus(run, status) {
  if (run.status !== status) {
    throw new Error(`expected status ${status}, got ${run.status}${run.error ? `: ${run.error.message}` : ""}`);
  }
}

async function main() {
  log(`Server ${BASE}, drill ${DRILL ? "on" : "off"}`);
  await call("GET", "/api/health");

  const nace = await call("GET", "/api/nace?q=archi");
  log(`GET /api/nace?q=archi: ${nace.groups.map((g) => g.display).join(", ")}`);

  log("Step 1: create the run and match activity codes");
  let run = await call("POST", "/api/runs", { ...SAMPLE, drill: DRILL });
  log(`  run ${run.id}, ${run.shortlist.length} groups shortlisted`);
  run = await waitIdle(run.id, "Step 1");
  expectStatus(run, "pick_activity");
  for (const c of run.candidates) log(`  candidate ${c.rank}: ${c.display} ${c.label} (${run.candidatesOrigin})`);

  log(`Gate 1: pick ${CHOICE.nace} with bands ${CHOICE.bands.join(", ")}`);
  await call("POST", `/api/runs/${run.id}/activity`, CHOICE);
  run = await waitIdle(run.id, "Steps 2 and 3");
  expectStatus(run, "review");
  const c = run.counts;
  log(
    `  counts ${c.source.origin} ${c.source.year}: total ${fmt(c.total.value)}, ` +
      c.bands.map((b) => `${b.band} ${fmt(b.value)}`).join(", ") +
      `, withheld ${c.withheldBands.join(", ") || "none"}`,
  );
  for (const a of run.assumptions) log(`  ${a.key}: ${a.low ?? "-"} / ${a.base ?? "-"} / ${a.high ?? "-"} (${a.origin})`);

  log("Gate 2: reject segment_share");
  if (run.assumptions.find((a) => a.key === "segment_share").low !== null) {
    await call("POST", `/api/runs/${run.id}/assumptions/segment_share`, { action: "reject", reason: REJECT_REASON });
    run = await waitIdle(run.id, "Rework");
    const seg = run.assumptions.find((a) => a.key === "segment_share");
    log(`  segment_share revision ${seg.revision}: ${seg.low} / ${seg.base} / ${seg.high}`);
  } else {
    log("  skipped: the draft failed, so the row has no values to reject");
  }

  log("Gate 2: edit price_per_month to 49 / 59 / 79");
  run = await call("POST", `/api/runs/${run.id}/assumptions/price_per_month`, PRICE_EDIT);

  for (const key of ["segment_share", "capture_share"]) {
    const row = run.assumptions.find((a) => a.key === key);
    if (row.low === null) {
      const [low, base, high] = FALLBACK_VALUES[key];
      log(`Gate 2: edit ${key} to ${low} / ${base} / ${high} (the model gave no values)`);
      run = await call("POST", `/api/runs/${run.id}/assumptions/${key}`, { action: "edit", low, base, high });
    } else {
      log(`Gate 2: approve ${key}`);
      run = await call("POST", `/api/runs/${run.id}/assumptions/${key}`, { action: "approve" });
    }
  }
  const m = run.market;
  log(`  TAM ${fmt(m.tam.base)}, SAM ${fmt(m.sam.base)}, SOM ${fmt(m.som.base)} EUR per year`);

  log("Step 5: finalize");
  await call("POST", `/api/runs/${run.id}/finalize`, {});
  run = await waitIdle(run.id, "Step 5");
  expectStatus(run, "done");
  log(`  ${run.result.questionsMissing ? "questions missing" : `${run.result.questions.length} investor questions`}`);
  for (const q of run.result.questions) log(`  [${q.target}] ${q.question}`);

  console.log("\nModel calls");
  console.log("  #  step       try  ok     prompt  completion  seconds  error");
  for (const call of run.calls) {
    console.log(
      `${String(call.id).padStart(3)}  ${call.step.padEnd(9)}  ${String(call.attempt).padStart(3)}  ${String(call.ok).padEnd(5)}  ` +
        `${fmt(call.promptTokens).padStart(6)}  ${fmt(call.completionTokens).padStart(10)}  ${(call.ms / 1000).toFixed(1).padStart(7)}  ${call.error ?? ""}`,
    );
  }
  console.log("\nPer step");
  const steps = new Map();
  for (const call of run.calls) {
    const s = steps.get(call.step) ?? { calls: 0, prompt: 0, completion: 0, ms: 0 };
    s.calls += 1;
    s.prompt += call.promptTokens ?? 0;
    s.completion += call.completionTokens ?? 0;
    s.ms += call.ms;
    steps.set(call.step, s);
  }
  for (const [step, s] of steps) {
    console.log(`  ${step.padEnd(9)} ${s.calls} calls, ${fmt(s.prompt)} prompt + ${fmt(s.completion)} completion tokens, ${(s.ms / 1000).toFixed(1)} s`);
  }
  const st = run.stats;
  console.log(
    `\nTotal: ${st.provider} ${st.model}, ${st.modelCalls} calls, ${fmt(st.promptTokens)} prompt + ${fmt(st.completionTokens)} completion tokens, ` +
      `${st.modelSeconds} s in the model, ${st.wallSeconds} s wall time for run ${run.id}`,
  );
}

main().catch((err) => {
  console.error(`${clock()}  smoke failed: ${err.message}`);
  process.exit(1);
});
