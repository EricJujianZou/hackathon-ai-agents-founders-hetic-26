"use client";
// The review slide: TAM, SAM and SOM, the Eurostat counts and the three
// assumptions, each number with exactly one pinned tag. A number the server
// has not sent yet shows its label over an outline, never a zero.
import { formatAssumption, formatCount, formatEURCompact } from "@/lib/client/format";
import { track } from "@/lib/client/track";
import {
  SIZE_BANDS,
  type Assumption,
  type AssumptionKey,
  type CountCell,
  type Counts,
  type MarketFigure,
  type Run,
  type SizeBand,
} from "@/lib/types";
import { PinnedTag } from "./PinnedTag";
import styles from "./SlideFrame.module.css";

const FIGURES = [
  { id: "tam", name: "TAM" },
  { id: "sam", name: "SAM" },
  { id: "som", name: "SOM" },
] as const;

function bandLabel(band: SizeBand | "TOTAL"): string {
  if (band === "TOTAL") return "All firms";
  return `${SIZE_BANDS.find((b) => b.code === band)?.label ?? band} persons`;
}

function SourceTag({ counts, cell, testId }: { counts: Counts; cell: CountCell; testId: string }) {
  const s = counts.source;
  return (
    <PinnedTag kind="source">
      <a href={s.apiUrl} target="_blank" rel="noreferrer" data-testid={testId} onClick={() => track("source_click")}>
        Eurostat
      </a>
      {s.origin === "snapshot" && s.snapshotDate ? ` snapshot of ${s.snapshotDate}, ` : " "}
      {s.dataset}, {s.geo}, {s.year}
      {cell.flagLabel ? `, ${cell.flagLabel}` : ""}
    </PinnedTag>
  );
}

function Pending({ name }: { name: string }) {
  return (
    <div className={styles.cell}>
      <span className={styles.name}>{name}</span>
      <span className={styles.slot} aria-hidden="true" />
    </div>
  );
}

function CountCellView({ counts, cell }: { counts: Counts; cell: CountCell }) {
  const id = cell.band === "TOTAL" ? "total" : `band-${cell.band}`;
  const withheld = cell.value === null;
  return (
    <div className={styles.cell} data-testid={`count-${id}`}>
      <span className={styles.name}>{bandLabel(cell.band)}</span>
      {withheld ? (
        <span className={styles.withheld}>withheld by Eurostat</span>
      ) : (
        <span className={`${styles.value} num`}>{formatCount(cell.value as number)}</span>
      )}
      <SourceTag
        counts={counts}
        cell={cell}
        testId={cell.band === "TOTAL" ? "source-link" : `source-link-${cell.band}`}
      />
    </div>
  );
}

function AssumptionCell({ a, widest }: { a: Assumption; widest: boolean }) {
  if (a.base === null) return <Pending name={a.label} />;
  const approved = a.status === "approved";
  const value = formatAssumption(a.unit, a.base);
  return (
    <div className={styles.cell} data-testid={`slide-assumption-${a.key}`}>
      <span className={styles.name}>{a.label}</span>
      <span className={`${styles.value} num`}>{widest ? <mark className="highlight">{value}</mark> : value}</span>
      <PinnedTag key={`${a.revision}-${a.status}`} kind={approved ? "approved" : "guess"}>
        {approved ? "Your assumption" : "Agent guess"}
      </PinnedTag>
    </div>
  );
}

export function SlideFrame({ run }: { run: Run }) {
  const { counts, market } = run;
  const group =
    counts?.group ??
    run.candidates.find((c) => c.code === run.choice?.nace) ??
    run.shortlist.find((g) => g.code === run.choice?.nace) ??
    null;
  const widestKey: AssumptionKey | null = market?.sensitivity.find((s) => s.widest)?.key ?? null;
  const chosenBands: SizeBand[] = run.choice?.bands ?? [];

  return (
    <section className={styles.frame} aria-label="Market slide" data-testid="slide-frame">
      {group && (
        <p className={styles.context}>
          {group.display} {group.label}, {run.countryLabel}
        </p>
      )}

      <div className={styles.row}>
        {FIGURES.map((f) => {
          const figure: MarketFigure | undefined = market?.[f.id];
          if (!market || !figure) return <Pending key={f.id} name={f.name} />;
          return (
            <div key={f.id} className={styles.cell} data-testid={`figure-${f.id}`}>
              <span className={styles.name}>{f.name}</span>
              <span className={`${styles.value} num`}>{formatEURCompact(figure.base)}</span>
              <PinnedTag
                key={market.allApproved ? "approved" : "guess"}
                kind={market.allApproved ? "approved" : "guess"}
              >
                {market.formula[f.id]}
              </PinnedTag>
            </div>
          );
        })}
      </div>

      <div className={`${styles.row} ${styles.counts}`}>
        {counts ? (
          [counts.total, ...counts.bands].map((cell) => (
            <CountCellView key={cell.band} counts={counts} cell={cell} />
          ))
        ) : (
          <>
            <Pending name={bandLabel("TOTAL")} />
            {chosenBands.map((b) => (
              <Pending key={b} name={bandLabel(b)} />
            ))}
          </>
        )}
      </div>

      <div className={styles.row}>
        {run.assumptions.length > 0
          ? run.assumptions.map((a) => <AssumptionCell key={a.key} a={a} widest={a.key === widestKey} />)
          : [0, 1, 2].map((i) => <Pending key={i} name="" />)}
      </div>
    </section>
  );
}
