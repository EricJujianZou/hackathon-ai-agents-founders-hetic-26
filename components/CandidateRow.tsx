"use client";
// One activity group as a radio row: the mono code, the official label (never
// truncated) and, for the agent's picks, its one-sentence reason as plain text.
import { withoutDashes } from "@/lib/client/format";
import type { NaceGroup } from "@/lib/types";
import styles from "./CandidateRow.module.css";

export function CandidateRow({
  group,
  reason,
  name,
  checked,
  onSelect,
  testId,
}: {
  group: NaceGroup;
  reason?: string | null;
  name: string;
  checked: boolean;
  onSelect: (code: string) => void;
  testId: string;
}) {
  return (
    <label className={styles.row} data-testid={testId} data-checked={checked ? "true" : "false"}>
      <input
        type="radio"
        className={styles.radio}
        name={name}
        value={group.code}
        checked={checked}
        onChange={() => onSelect(group.code)}
      />
      <span className={styles.code}>{group.display}</span>
      <span className={styles.text}>
        <span className={styles.label}>{group.label}</span>
        {reason && <span className={styles.reason}>{withoutDashes(reason)}</span>}
      </span>
    </label>
  );
}

/** Same footprint as a row, for the time before the agent's picks arrive. */
export function CandidatePlaceholder() {
  return <div className={styles.placeholder} aria-hidden="true" />;
}
