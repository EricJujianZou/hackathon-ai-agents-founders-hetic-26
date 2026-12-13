// Work done once when the next start process boots (called from instrumentation.ts):
// runs left mid-step by a restart are failed with a message, runs older than 30 days
// are deleted, and the model is loaded into memory so the first run does not wait.
import { warmUp } from "./llm";
import { sweepRuns } from "./runs";

export async function onServerStart(): Promise<void> {
  try {
    const { failed, deleted } = sweepRuns();
    if (failed || deleted) console.log(`startup sweep: ${failed} runs failed, ${deleted} old runs deleted`);
  } catch (err) {
    console.error("startup sweep failed:", err);
  }
  // Not awaited: loading the model can take a minute, and the server answers meanwhile.
  void warmUp();
}
