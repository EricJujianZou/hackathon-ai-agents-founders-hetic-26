"use client";
// Polls GET /api/runs/:id once per second while run.progress is not null and
// stops otherwise. An action that returns a Run hands it to setRun, which
// restarts polling when the new run has progress again.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiError, Run } from "@/lib/types";
import { getRun } from "./api";
import { forgetRun, peekRun } from "./runCache";

export const POLL_MS = 1000;

export interface RunState {
  run: Run | null;
  error: ApiError | null;
  setRun: (run: Run) => void;
}

export function useRun(id: string): RunState {
  const [run, setRunState] = useState<Run | null>(() => peekRun(id));
  const [error, setError] = useState<ApiError | null>(null);
  // Bumped by setRun so the polling effect restarts after an action.
  const [epoch, setEpoch] = useState(0);
  const latest = useRef<Run | null>(run);

  useEffect(() => {
    forgetRun(id);
  }, [id]);

  const setRun = useCallback((next: Run) => {
    latest.current = next;
    setRunState(next);
    setError(null);
    setEpoch((e) => e + 1);
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      const res = await getRun(id);
      if (stopped) return;
      if (res.ok) {
        latest.current = res.data;
        setRunState(res.data);
        setError(null);
        if (res.data.progress !== null) timer = setTimeout(tick, POLL_MS);
      } else {
        setError(res.error);
        // A missing run will not appear later; anything else is retried.
        if (res.error.code !== "not_found") timer = setTimeout(tick, POLL_MS);
      }
    };

    const current = latest.current;
    if (current === null) {
      void tick();
    } else if (current.progress !== null) {
      timer = setTimeout(tick, POLL_MS);
    }

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [id, epoch]);

  return { run, error, setRun };
}
