// A square tag pinned to one number with a 1px leader line. It says where the
// number came from: a Eurostat count (solid), an agent guess (dashed) or an
// assumption the founder approved (solid with a check). The caller changes
// the React key when the state changes, so the tag pins in again.
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./PinnedTag.module.css";

export type TagKind = "source" | "guess" | "approved";

export function PinnedTag({ kind, children, testId }: { kind: TagKind; children: ReactNode; testId?: string }) {
  return (
    <span className={styles.tag} data-kind={kind} data-testid={testId}>
      {kind === "approved" && <Check className={styles.check} size={14} aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}
