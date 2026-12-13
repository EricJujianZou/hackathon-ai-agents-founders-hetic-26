"use client";
// The one counter on the page: the running step, its retry, the queue and the
// elapsed seconds over a 2px moving bar. Fixed to the bottom edge; the body
// reserves its height, so nothing shifts when a step starts or ends.
import { useEffect, useState } from "react";
import { elapsedSeconds, formatDuration } from "@/lib/client/format";
import styles from "./StatusLine.module.css";

export interface StatusInfo {
  label: string;
  startedAt: string;
  attempt?: number;
  maxAttempts?: number;
  queuedBehind?: number;
}

export function StatusLine({ status }: { status: StatusInfo | null }) {
  const [now, setNow] = useState(() => Date.now());
  const active = status !== null;
  const startedAt = status?.startedAt ?? null;

  useEffect(() => {
    if (startedAt === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  return (
    <div
      className={styles.status}
      data-testid="status-line"
      data-active={active ? "true" : "false"}
      role="status"
      aria-live="polite"
    >
      {status && (
        <>
          <div className={styles.bar} aria-hidden="true">
            <span className={styles.segment} />
          </div>
          <div className={`container ${styles.text}`}>
            <span>{status.label}</span>
            {status.attempt !== undefined && status.maxAttempts !== undefined && status.attempt > 1 && (
              <span>
                attempt {status.attempt} of {status.maxAttempts}
              </span>
            )}
            {status.queuedBehind !== undefined && status.queuedBehind > 0 && (
              <span>waiting behind {status.queuedBehind}</span>
            )}
            <span className="num">{formatDuration(elapsedSeconds(status.startedAt, now))}</span>
          </div>
        </>
      )}
    </div>
  );
}
