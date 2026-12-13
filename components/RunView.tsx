"use client";
// Picks the screen from Run.status and owns the status line. Every action
// shows its own step label at once, then the server's progress takes over.
import { CircleX } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { actOnAssumption, finalizeRun, pickActivity, type ApiResult } from "@/lib/client/api";
import { track } from "@/lib/client/track";
import { useRun } from "@/lib/client/useRun";
import type { ActivityChoice, AssumptionAction, AssumptionKey, Run, RunStatus } from "@/lib/types";
import { ActivityPick } from "./ActivityPick";
import { ReviewScreen } from "./ReviewScreen";
import { SlideResult } from "./SlideResult";
import { StatusLine, type StatusInfo } from "./StatusLine";
import styles from "./RunView.module.css";

const now = () => new Date().toISOString();

function pendingLabel(key: AssumptionKey, action: AssumptionAction): string {
  return action.action === "reject" ? `Reworking ${key.replace(/_/g, " ")}` : "Saving";
}

function Stopped({ message }: { message: string }) {
  return (
    <main className={`container ${styles.page}`}>
      <section className={styles.column}>
        <h1 className={styles.title}>This run stopped</h1>
        <p className="message message-bad" role="alert" data-testid="run-error">
          <CircleX size={16} aria-hidden="true" />
          <span>{message}</span>
        </p>
        <Link href="/">Start a new run</Link>
      </section>
    </main>
  );
}

export function RunView({ id, repoUrl }: { id: string; repoUrl: string | null }) {
  const { run, error, setRun } = useRun(id);
  const [pending, setPending] = useState<StatusInfo | null>(null);
  const [openedAt] = useState(now);
  const lastStatus = useRef<RunStatus | null>(run?.status ?? null);

  // finalize: the slide is shown after an export in this visit.
  useEffect(() => {
    if (!run) return;
    const before = lastStatus.current;
    lastStatus.current = run.status;
    if (run.status === "done" && before !== null && before !== "done") {
      track("finalize", {
        wallSeconds: run.stats.wallSeconds,
        modelCalls: run.stats.modelCalls,
        provider: run.stats.provider,
      });
    }
  }, [run]);

  const act = async (label: string, call: () => Promise<ApiResult<Run>>): Promise<ApiResult<Run>> => {
    setPending({ label, startedAt: now() });
    const res = await call();
    setPending(null);
    if (res.ok) setRun(res.data);
    return res;
  };

  const progress: StatusInfo | null = run?.progress
    ? {
        label: run.progress.label,
        startedAt: run.progress.startedAt,
        attempt: run.progress.attempt,
        maxAttempts: run.progress.maxAttempts,
        queuedBehind: run.progress.queuedBehind,
      }
    : null;

  let screen: React.ReactNode;
  let status: StatusInfo | null = pending ?? progress;

  if (!run) {
    if (error) {
      screen = <Stopped message={error.message} />;
      status = null;
    } else {
      screen = <main className={`container ${styles.page}`} aria-busy="true" data-testid="run-loading" />;
      status = { label: "Loading the run", startedAt: openedAt };
    }
  } else if (run.status === "failed") {
    screen = <Stopped message={run.error?.message ?? "The run failed."} />;
  } else if (run.status === "classifying" || run.status === "pick_activity") {
    screen = (
      <ActivityPick
        run={run}
        busy={pending !== null}
        onConfirm={async (choice: ActivityChoice) => {
          const res = await act("Fetching Eurostat counts", () => pickActivity(run.id, choice));
          return res.ok ? null : res.error.message;
        }}
      />
    );
  } else if (run.status === "fetching" || run.status === "drafting" || run.status === "review") {
    screen = (
      <ReviewScreen
        run={run}
        onAct={async (key, action) => {
          const res = await act(pendingLabel(key, action), () => actOnAssumption(run.id, key, action));
          if (res.ok) {
            const name =
              action.action === "approve"
                ? "assumption_approve"
                : action.action === "edit"
                  ? "assumption_edit"
                  : "assumption_reject";
            track(name, { key });
            return null;
          }
          return res.error.message;
        }}
        onExport={() => act("Writing investor questions", () => finalizeRun(run.id))}
      />
    );
  } else {
    screen = <SlideResult run={run} repoUrl={repoUrl} />;
  }

  return (
    <>
      {screen}
      <StatusLine status={status} />
    </>
  );
}
