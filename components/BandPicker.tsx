"use client";
// The six non-overlapping Eurostat size bands, by persons employed.
import { SIZE_BANDS, type SizeBand } from "@/lib/types";
import styles from "./BandPicker.module.css";

export function BandPicker({
  value,
  onChange,
}: {
  value: ReadonlySet<SizeBand>;
  onChange: (next: Set<SizeBand>) => void;
}) {
  const toggle = (code: SizeBand) => {
    const next = new Set(value);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    onChange(next);
  };

  return (
    <fieldset className={styles.set}>
      <legend className={styles.legend}>Firm size in persons employed</legend>
      <div className={styles.grid}>
        {SIZE_BANDS.map((b) => (
          <label key={b.code} className={styles.band} data-checked={value.has(b.code) ? "true" : "false"}>
            <input
              type="checkbox"
              className={styles.box}
              data-testid={`band-${b.code}`}
              checked={value.has(b.code)}
              onChange={() => toggle(b.code)}
            />
            <span className="num">{b.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
