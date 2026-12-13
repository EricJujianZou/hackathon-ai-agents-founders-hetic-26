"use client";
// Slide: the result to copy into a deck. The three numerals come first; the
// formulas sit behind a click; the question aimed at the widest swing gets
// the highlighter.
import { Check, CircleX, Copy, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { formatCompact, formatCount, formatDuration, formatEURCompact, withoutDashes } from "@/lib/client/format";
import { track } from "@/lib/client/track";
import type { Run } from "@/lib/types";
import styles from "./SlideResult.module.css";

const FIGURES = [
  { id: "tam", name: "TAM" },
  { id: "sam", name: "SAM" },
  { id: "som", name: "SOM" },
] as const;

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Falls through to the textarea copy below.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function SlideResult({ run, repoUrl }: { run: Run; repoUrl: string | null }) {
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  const { market, result, stats } = run;
  const widestKey = market?.sensitivity.find((s) => s.widest)?.key ?? null;
  const highlighted = result?.questions.findIndex((q) => q.target === widestKey) ?? -1;

  const copy = async () => {
    if (!result) return;
    track("copy_markdown");
    setCopied((await copyText(result.markdown)) ? "done" : "failed");
  };

  return (
    <main className={`container ${styles.page}`}>
      <h1 className="sr-only">Market size</h1>

      {market && (
        <div className={styles.figures}>
          {FIGURES.map((f) => (
            <div key={f.id} className={styles.figure} data-testid={`slide-${f.id}`}>
              <span className={styles.name}>{f.name}</span>
              <span className={`${styles.numeral} num`}>{formatEURCompact(market[f.id].base)}</span>
              <span className={`${styles.range} num`}>
                {formatCompact(market[f.id].low)} to {formatCompact(market[f.id].high)} EUR
              </span>
            </div>
          ))}
        </div>
      )}

      <div className={styles.column}>
        {/* The copy action sits under the numerals so it is on the first screen at 390 and 1440. */}
        <div className={styles.copy}>
          <button
            type="button"
            className="btn-primary"
            data-testid="copy-markdown"
            disabled={result === null}
            onClick={copy}
          >
            {copied === "done" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
            {copied === "done" ? "Copied" : "Copy Markdown"}
          </button>
          {copied === "failed" && (
            <p className="message message-bad" role="alert">
              <CircleX size={16} aria-hidden="true" />
              <span>The browser blocked the clipboard.</span>
            </p>
          )}
        </div>

        {market && (
          <details className={styles.formulas} data-testid="formulas">
            <summary className={styles.summary}>Formulas</summary>
            <ul className={styles.formulaList}>
              {FIGURES.map((f) => (
                <li key={f.id} className="num">
                  {f.name}: {market.formula[f.id]}
                </li>
              ))}
            </ul>
          </details>
        )}

        <section className={styles.section} aria-labelledby="questions-title">
          <h2 className={styles.heading} id="questions-title">
            Questions an investor will ask
          </h2>
          {result === null ? (
            <ol className={styles.questions} aria-busy="true">
              {[0, 1, 2].map((i) => (
                <li key={i} className={styles.placeholder} aria-hidden="true" />
              ))}
            </ol>
          ) : result.questionsMissing ? (
            <p className="message" data-testid="questions-missing">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>The investor questions are missing because the model failed three times.</span>
            </p>
          ) : (
            <ol className={styles.questions}>
              {result.questions.map((q, i) => (
                <li key={i} className={styles.question} data-testid="investor-question" data-target={q.target}>
                  <span className={styles.questionText}>
                    {i === highlighted ? <mark className="highlight">{withoutDashes(q.question)}</mark> : withoutDashes(q.question)}
                  </span>
                  <span className={styles.why}>{withoutDashes(q.why)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        {result && result.sources.length > 0 && (
          <section className={styles.section} aria-labelledby="sources-title">
            <h2 className={styles.heading} id="sources-title">
              Sources
            </h2>
            <ul className={styles.sources}>
              {result.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noreferrer" onClick={() => track("source_click")}>
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className={`${styles.stats} num`} data-testid="run-stats">
          <span>Run time {formatDuration(stats.wallSeconds)}</span>
          <span>{formatCount(stats.modelCalls)} model calls</span>
          <span>
            {formatCount(stats.promptTokens)} + {formatCount(stats.completionTokens)} tokens
          </span>
          <span>
            {stats.model} on {stats.provider}
          </span>
          {stats.handMinutes !== null && <span>By hand {formatCount(stats.handMinutes)} min</span>}
        </p>
      </div>

      <footer className={styles.footer}>
        <Link href="/">Start a new run</Link>
        {repoUrl && (
          <a href={repoUrl} target="_blank" rel="noreferrer" data-testid="repo-link" onClick={() => track("repo_click")}>
            Source on GitHub
          </a>
        )}
        <span>Built with AI tools</span>
      </footer>
    </main>
  );
}
