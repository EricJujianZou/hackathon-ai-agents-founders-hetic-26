"use client";
// Review (gate 2): the slide with pinned tags on the left, one row per
// assumption on the right, the step log below.
import { CircleX } from "lucide-react";
import { useState } from "react";
import type { ApiResult } from "@/lib/client/api";
import type { AssumptionAction, AssumptionKey, Run } from "@/lib/types";
import { AssumptionPlaceholder, AssumptionRow } from "./AssumptionRow";
import { SensitivityBars } from "./SensitivityBars";
import { SlideFrame } from "./SlideFrame";
import { StepLog } from "./StepLog";
import styles from "./ReviewScreen.module.css";

export function ReviewScreen({
  run,
  onAct,
  onExport,
}: {
  run: Run;
  onAct: (key: AssumptionKey, action: AssumptionAction) => Promise<string | null>;
  onExport: () => Promise<ApiResult<Run>>;
}) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const inReview = run.status === "review";
  const canExport = inReview && run.market?.allApproved === true && run.progress === null && !exporting;

  const exportSlide = async () => {
    if (!canExport) return;
    setExporting(true);
    setExportError(null);
    const res = await onExport();
    setExporting(false);
    if (res.ok) return;
    if (res.error.code === "unapproved" && res.error.keys?.length) {
      const labels = res.error.keys.map((k) => run.assumptions.find((a) => a.key === k)?.label ?? k);
      setExportError(`Still waiting for you: ${labels.join(", ")}.`);
    } else {
      setExportError(res.error.message);
    }
  };

  return (
    <main className={`container ${styles.page}`}>
      <div className={styles.grid}>
        <div className={styles.slide}>
          <SlideFrame run={run} />
        </div>

        <section className={styles.panel} aria-labelledby="review-title">
          <h1 className={styles.title} id="review-title">
            Check each assumption
          </h1>
          <ol className={styles.rows} aria-busy={run.assumptions.length === 0}>
            {run.assumptions.length > 0
              ? run.assumptions.map((a) => (
                  <li key={a.key} data-testid="assumption-row">
                    <AssumptionRow a={a} locked={!inReview} onAct={(action) => onAct(a.key, action)} />
                  </li>
                ))
              : [0, 1, 2].map((i) => (
                  <li key={i}>
                    <AssumptionPlaceholder />
                  </li>
                ))}
          </ol>

          {run.market && run.market.sensitivity.length > 0 && <SensitivityBars bars={run.market.sensitivity} />}
        </section>

        {/* Outside the panel so that, under 900px, it can stick to the bottom
            of the screen from the first scroll position. */}
        <div className={styles.actions}>
          <button
            type="button"
            className="btn-primary"
            data-testid="export-button"
            disabled={!canExport}
            onClick={exportSlide}
          >
            Export slide
          </button>
          {exportError && (
            <p className="message message-bad" role="alert" data-testid="export-error">
              <CircleX size={16} aria-hidden="true" />
              <span>{exportError}</span>
            </p>
          )}
        </div>

        <div className={styles.log}>
          <StepLog run={run} />
        </div>
      </div>
    </main>
  );
}
