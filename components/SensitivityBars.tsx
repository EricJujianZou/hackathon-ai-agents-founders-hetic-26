// How far SOM moves when one assumption goes from low to high and the others
// stay at base. Plain divs; each width is the server's swing relative to the
// largest swing. The widest bar is in the accent.
import { formatCount } from "@/lib/client/format";
import type { SensitivityBar } from "@/lib/types";
import styles from "./SensitivityBars.module.css";

export function SensitivityBars({ bars }: { bars: SensitivityBar[] }) {
  const max = Math.max(...bars.map((b) => b.swing), 0);
  return (
    <section className={styles.bars} aria-labelledby="swing-title">
      <h2 className={styles.title} id="swing-title">
        SOM from low to high
      </h2>
      <ul className={styles.list}>
        {bars.map((b) => (
          <li key={b.key} className={styles.item}>
            <span className={styles.label}>{b.label}</span>
            <span className={`${styles.range} num`}>
              {formatCount(b.somAtLow)} to {formatCount(b.somAtHigh)} EUR
            </span>
            <div className={styles.track}>
              <div
                className={styles.bar}
                data-testid="sensitivity-bar"
                data-key={b.key}
                data-widest={b.widest ? "true" : "false"}
                style={{ width: `${max > 0 ? (b.swing / max) * 100 : 0}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
