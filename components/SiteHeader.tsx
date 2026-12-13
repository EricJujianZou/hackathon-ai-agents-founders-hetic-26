import { ThemeToggle } from "./ThemeToggle";
import styles from "./SiteHeader.module.css";

// The wordmark is plain text, not a link: DESIGN.md checklist 4 wants every
// link in --link with an underline, and the run pages carry their own
// underlined link back to the start.
export function SiteHeader() {
  return (
    <header className={styles.header}>
      <div className={`container ${styles.row}`}>
        <span className={styles.mark}>Market Count</span>
        <div className={styles.cell}>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
