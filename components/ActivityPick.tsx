"use client";
// Pick activity (gate 1): the founder picks the activity group and the size
// bands before any number is fetched. Nothing is preselected.
import { CircleX, Info, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { searchNace } from "@/lib/client/api";
import { track } from "@/lib/client/track";
import { SIZE_BANDS, type ActivityChoice, type NaceGroup, type Run, type SizeBand } from "@/lib/types";
import { BandPicker } from "./BandPicker";
import { CandidatePlaceholder, CandidateRow } from "./CandidateRow";
import styles from "./ActivityPick.module.css";

const SEARCH_DEBOUNCE_MS = 250;
const MAX_RESULTS = 8;

export function ActivityPick({
  run,
  busy,
  onConfirm,
}: {
  run: Run;
  busy: boolean;
  onConfirm: (choice: ActivityChoice, fromCandidates: boolean) => Promise<string | null>;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [bands, setBands] = useState<Set<SizeBand>>(() => new Set());
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NaceGroup[]>([]);
  const [error, setError] = useState<string | null>(null);
  const searched = useRef(false);

  useEffect(() => {
    const q = query.trim();
    if (q === "") {
      setResults([]);
      return;
    }
    let stale = false;
    const timer = setTimeout(async () => {
      if (!searched.current) {
        searched.current = true;
        track("nace_search");
      }
      const res = await searchNace(q);
      if (stale) return;
      setResults(res.ok ? res.data.groups.slice(0, MAX_RESULTS) : []);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  const classifying = run.status === "classifying";
  const ready = run.status === "pick_activity" && selected !== null && bands.size > 0 && !busy;

  const confirm = async () => {
    if (!ready || selected === null) return;
    setError(null);
    const choice: ActivityChoice = {
      nace: selected,
      bands: SIZE_BANDS.map((b) => b.code).filter((code) => bands.has(code)),
    };
    const fromCandidates = run.candidates.some((c) => c.code === selected);
    track("pick_activity", { nace: choice.nace, bands: choice.bands, fromCandidates });
    const message = await onConfirm(choice, fromCandidates);
    if (message) setError(message);
  };

  const keyword = run.candidatesOrigin === "keyword";

  return (
    <main className={`container ${styles.page}`}>
      <section className={styles.column} aria-busy={classifying}>
        <h1 className={styles.title} id="pick-title">
          Which activity are your buyers in?
        </h1>

        <div className={styles.rows} role="radiogroup" aria-labelledby="pick-title">
          {classifying
            ? [0, 1, 2].map((i) => <CandidatePlaceholder key={i} />)
            : run.candidates.map((c) => (
                <CandidateRow
                  key={c.code}
                  group={c}
                  reason={keyword ? null : c.reason}
                  name="activity"
                  checked={selected === c.code}
                  onSelect={setSelected}
                  testId={`candidate-${c.code}`}
                />
              ))}
        </div>

        {/* DESIGN.md Error states: the fallback line sits under the rows it explains. */}
        {keyword && !classifying && (
          <p className={`message ${styles.fallback}`} data-testid="keyword-fallback">
            <Info size={16} aria-hidden="true" />
            <span>The model did not answer, so these groups are matched by keyword.</span>
          </p>
        )}

        <div className={styles.search}>
          <label className={styles.label} htmlFor="nace-search">
            Search every activity group
          </label>
          <div className={styles.searchField}>
            <Search size={16} aria-hidden="true" className={styles.searchIcon} />
            <input
              id="nace-search"
              type="search"
              className={`field ${styles.searchInput}`}
              data-testid="nace-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          {results.length > 0 && (
            <div className={styles.rows} role="radiogroup" aria-label="Search results">
              {results.map((g) => (
                <CandidateRow
                  key={g.code}
                  group={g}
                  name="activity-search"
                  checked={selected === g.code}
                  onSelect={setSelected}
                  testId={`nace-result-${g.code}`}
                />
              ))}
            </div>
          )}
        </div>

        <BandPicker value={bands} onChange={setBands} />

        <div className={styles.actions}>
          <button
            type="button"
            className="btn-primary"
            data-testid="confirm-activity"
            disabled={!ready}
            onClick={confirm}
          >
            Confirm
          </button>
          {error && (
            <p className="message message-bad" role="alert">
              <CircleX size={16} aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
