// One model job at a time across all runs, so the CPU serves one call at a time.
// The worker state lives on globalThis so it survives module reloads in one process.
// Other background tasks (the Eurostat fetch) are tracked here too, so tests and the
// smoke script can wait until all work has finished.
import type { StepName } from "@/lib/types";

export interface Job {
  runId: string;
  step: StepName;
  run: () => Promise<void>;
}

interface QueueState {
  running: Job | null;
  waiting: Job[];
  tasks: Set<Promise<unknown>>;
}

const g = globalThis as unknown as { __marketCountQueue?: QueueState };

function state(): QueueState {
  g.__marketCountQueue ??= { running: null, waiting: [], tasks: new Set() };
  return g.__marketCountQueue;
}

function track(p: Promise<unknown>): void {
  const s = state();
  s.tasks.add(p);
  p.finally(() => s.tasks.delete(p)).catch(() => {});
}

function pump(): void {
  const s = state();
  if (s.running || s.waiting.length === 0) return;
  const job = s.waiting.shift()!;
  s.running = job;
  const p = Promise.resolve()
    .then(job.run)
    .catch((err) => console.error(`job ${job.step} for run ${job.runId} failed:`, err))
    .finally(() => {
      s.running = null;
      pump();
    });
  track(p);
}

export function enqueue(job: Job): void {
  state().waiting.push(job);
  pump();
}

// Model jobs waiting for the worker (the running one not included).
export function waitingCount(): number {
  return state().waiting.length;
}

// Model jobs of other runs ahead of this run's next job; 0 when its job is running.
export function jobsAhead(runId: string): number {
  const s = state();
  if (s.running?.runId === runId) return 0;
  const idx = s.waiting.findIndex((j) => j.runId === runId);
  if (idx === -1) return 0;
  const ahead = s.waiting.slice(0, idx).filter((j) => j.runId !== runId).length;
  return ahead + (s.running && s.running.runId !== runId ? 1 : 0);
}

export function isQueued(runId: string, step?: StepName): boolean {
  const s = state();
  const match = (j: Job | null) => !!j && j.runId === runId && (!step || j.step === step);
  return match(s.running) || s.waiting.some(match);
}

// Runs a non-model task in the background and tracks it.
export function background(task: () => Promise<void>): void {
  track(
    Promise.resolve()
      .then(task)
      .catch((err) => console.error("background task failed:", err)),
  );
}

// Resolves when no job is running or waiting and no background task is left.
export async function settled(): Promise<void> {
  const s = state();
  while (s.running || s.waiting.length || s.tasks.size) {
    await Promise.allSettled([...s.tasks]);
    await new Promise((r) => setTimeout(r, 0));
  }
}
