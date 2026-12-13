"use client";
// Every model call and event of the run, in time order, behind a closed
// details element. Times are offsets from the run's start.
import { Check, ChevronRight, CircleX, Info, TriangleAlert, X } from "lucide-react";
import { formatCount, withoutDashes } from "@/lib/client/format";
import { track } from "@/lib/client/track";
import type { ModelCall, Run, RunEvent } from "@/lib/types";
import styles from "./StepLog.module.css";

type Entry = { at: string; kind: "call"; call: ModelCall } | { at: string; kind: "event"; event: RunEvent };

function offset(createdAt: string, at: string): string {
  const s = Math.max(0, Math.floor((Date.parse(at) - Date.parse(createdAt)) / 1000));
  if (Number.isNaN(s)) return "0:00";
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function CallLine({ call }: { call: ModelCall }) {
  const tokens =
    call.promptTokens !== null && call.completionTokens !== null
      ? `, ${formatCount(call.promptTokens)} + ${formatCount(call.completionTokens)} tokens`
      : "";
  return (
    <span className={styles.text}>
      <span>
        {call.step} attempt {call.attempt}, {(call.ms / 1000).toFixed(1)} s{tokens}, {call.model} on {call.provider}
        {call.drill ? ", drill" : ""}
      </span>
      {call.error && <span className={styles.error}>{call.error}</span>}
    </span>
  );
}

function CallIcon({ call }: { call: ModelCall }) {
  if (call.ok) return <Check className={styles.ok} size={14} aria-label="Passed" />;
  return <X className={styles.bad} size={14} aria-label="Failed" />;
}

function EventIcon({ level }: { level: RunEvent["level"] }) {
  if (level === "error") return <CircleX className={styles.bad} size={14} aria-label="Error" />;
  if (level === "warn") return <TriangleAlert size={14} aria-label="Warning" />;
  return <Info size={14} aria-label="Info" />;
}

export function StepLog({ run }: { run: Run }) {
  const entries: Entry[] = [
    ...run.calls.map((call) => ({ at: call.at, kind: "call" as const, call })),
    ...run.events.map((event) => ({ at: event.at, kind: "event" as const, event })),
  ].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));

  return (
    <details
      className={styles.log}
      data-testid="step-log"
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open) track("step_log_open");
      }}
    >
      <summary className={styles.summary}>
        <ChevronRight className={styles.chevron} size={16} aria-hidden="true" />
        Step log
      </summary>
      <ol className={styles.list}>
        {entries.map((e, i) => (
          <li key={i} className={styles.entry} data-testid="step-log-row">
            <span className={`${styles.time} num`}>{offset(run.createdAt, e.at)}</span>
            {e.kind === "call" ? <CallIcon call={e.call} /> : <EventIcon level={e.event.level} />}
            {e.kind === "call" ? <CallLine call={e.call} /> : <span className={styles.text}>{withoutDashes(e.event.text)}</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}
