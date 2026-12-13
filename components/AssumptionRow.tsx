"use client";
// One assumption at gate 2, in the Cortea row pattern: state icon, label and
// values, the agent's reason and challenge as plain text, then approve, edit
// or reject. A rejected row shows its own moving bar while the agent reworks
// it; the other rows stay usable.
import { Check, Circle, CircleHelp, CircleX, Info, Pencil, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { formatAssumption } from "@/lib/client/format";
import type { Assumption, AssumptionAction } from "@/lib/types";
import styles from "./AssumptionRow.module.css";

type Mode = "view" | "edit" | "reject";

function StateIcon({ status }: { status: Assumption["status"] }) {
  if (status === "approved") return <Check className={styles.ok} size={16} aria-label="Approved" />;
  if (status === "reworking") return <X className={styles.bad} size={16} aria-label="Rejected" />;
  return <Circle className={styles.pending} size={16} aria-label="Waiting for you" />;
}

function toNumber(s: string): number | null {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function AssumptionRow({
  a,
  locked,
  onAct,
}: {
  a: Assumption;
  locked: boolean;
  onAct: (action: AssumptionAction) => Promise<string | null>;
}) {
  const [mode, setMode] = useState<Mode>("view");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [low, setLow] = useState("");
  const [base, setBase] = useState("");
  const [high, setHigh] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");

  const reworking = a.status === "reworking";
  const disabled = locked || busy || reworking;
  const unit = a.unit === "percent" ? "%" : "EUR";
  const lastRejection = a.rejections.length > 0 ? a.rejections[a.rejections.length - 1] : null;

  const run = async (action: AssumptionAction): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const message = await onAct(action);
    setBusy(false);
    if (message) {
      setError(message);
      return false;
    }
    return true;
  };

  const openEdit = () => {
    setLow(a.low === null ? "" : String(a.low));
    setBase(a.base === null ? "" : String(a.base));
    setHigh(a.high === null ? "" : String(a.high));
    setNote("");
    setError(null);
    setMode("edit");
  };

  const saveEdit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const l = toNumber(low);
    const b = toNumber(base);
    const h = toNumber(high);
    if (l === null || b === null || h === null) {
      setError("Enter a number in low, base and high.");
      return;
    }
    const action: AssumptionAction = { action: "edit", low: l, base: b, high: h };
    if (note.trim() !== "") action.note = note.trim();
    if (await run(action)) setMode("view");
  };

  const sendReject = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (await run({ action: "reject", reason: reason.trim() })) {
      setReason("");
      setMode("view");
    }
  };

  return (
    <article
      className={styles.row}
      data-testid={`assumption-${a.key}`}
      data-revision={a.revision}
      data-status={a.status}
      data-origin={a.origin}
    >
      <div className={styles.head}>
        <StateIcon status={a.status} />
        <span className={styles.label}>{a.label}</span>
        {a.base !== null && <span className={`${styles.base} num`}>{formatAssumption(a.unit, a.base)}</span>}
      </div>

      {a.low !== null && a.high !== null && (
        <p className={`${styles.range} num`}>
          {formatAssumption(a.unit, a.low)} to {formatAssumption(a.unit, a.high)}
        </p>
      )}

      {a.origin === "none" && (
        <p className={`message ${styles.line}`}>
          <Info size={16} aria-hidden="true" />
          <span>The model gave no values for this row. Enter them with Edit.</span>
        </p>
      )}

      {a.reason && <p className={styles.reason}>{a.reason}</p>}

      {a.challenge && (
        <p className={styles.challenge}>
          <CircleHelp size={16} aria-hidden="true" />
          <span>{a.challenge}</span>
        </p>
      )}

      {lastRejection && (
        <p className={styles.trail}>
          <X className={styles.bad} size={16} aria-hidden="true" />
          <span>{lastRejection.reason}</span>
        </p>
      )}

      {reworking && (
        <div className={styles.rework} data-testid="row-reworking">
          <div className={styles.bar} aria-hidden="true">
            <span />
          </div>
          <span>Reworking</span>
        </div>
      )}

      {mode === "view" && (
        <div className={styles.actions}>
          {a.status !== "approved" && (
            <button
              type="button"
              className="btn"
              data-testid="approve"
              disabled={disabled || a.base === null}
              onClick={() => void run({ action: "approve" })}
            >
              <Check size={16} aria-hidden="true" />
              Approve
            </button>
          )}
          <button type="button" className="btn" data-testid="edit" disabled={disabled} onClick={openEdit}>
            <Pencil size={16} aria-hidden="true" />
            Edit
          </button>
          <button
            type="button"
            className="btn"
            data-testid="reject"
            disabled={disabled || a.origin === "none"}
            onClick={() => {
              setError(null);
              setMode("reject");
            }}
          >
            <X size={16} aria-hidden="true" />
            Reject
          </button>
        </div>
      )}

      {mode === "edit" && (
        <form className={styles.form} onSubmit={saveEdit}>
          <div className={styles.numbers}>
            {(
              [
                ["low", "Low", low, setLow],
                ["base", "Base", base, setBase],
                ["high", "High", high, setHigh],
              ] as const
            ).map(([id, label, value, set]) => (
              <label key={id} className={styles.numberField}>
                <span className={styles.fieldLabel}>
                  {label} ({unit})
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  className="field num"
                  data-testid={`edit-${id}`}
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  required
                />
              </label>
            ))}
          </div>
          <label className={styles.noteField}>
            <span className={styles.fieldLabel}>Note</span>
            <input
              type="text"
              className="field"
              data-testid="edit-note"
              value={note}
              maxLength={300}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className={styles.actions}>
            <button type="submit" className="btn" data-testid="save-edit" disabled={busy}>
              <Check size={16} aria-hidden="true" />
              Save
            </button>
            <button type="button" className="btn" data-testid="cancel-edit" onClick={() => setMode("view")}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode === "reject" && (
        <form className={styles.form} onSubmit={sendReject}>
          <label className={styles.noteField}>
            <span className={styles.fieldLabel}>What is wrong with it</span>
            <textarea
              className="field"
              data-testid="reason-input"
              value={reason}
              rows={2}
              minLength={5}
              maxLength={300}
              required
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className={styles.actions}>
            <button type="submit" className="btn" data-testid="send-reject" disabled={busy}>
              <X size={16} aria-hidden="true" />
              Send
            </button>
            <button type="button" className="btn" data-testid="cancel-reject" onClick={() => setMode("view")}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="message message-bad" role="alert">
          <CircleX size={16} aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </article>
  );
}

/** Same footprint as a row, for the time before the draft lands. */
export function AssumptionPlaceholder() {
  return <div className={styles.placeholder} aria-hidden="true" />;
}
