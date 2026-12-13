"use client";
// Describe screen: the sample is filled in, so Start works on the first click.
import { CircleX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createRun } from "@/lib/client/api";
import { primeRun } from "@/lib/client/runCache";
import { track } from "@/lib/client/track";
import { COUNTRIES, SAMPLE } from "@/lib/types";
import { StatusLine, type StatusInfo } from "./StatusLine";
import styles from "./DescribeForm.module.css";

export function DescribeForm({ drill }: { drill: boolean }) {
  const router = useRouter();
  const [description, setDescription] = useState<string>(SAMPLE.description);
  const [country, setCountry] = useState<string>(SAMPLE.country);
  const [pending, setPending] = useState<StatusInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    setError(null);
    setPending({ label: "Matching activity codes", startedAt: new Date().toISOString() });
    track("start_run", { country, sample: description === SAMPLE.description, drill });
    const res = await createRun({ description, country, drill });
    if (res.ok) {
      primeRun(res.data);
      router.push(`/runs/${encodeURIComponent(res.data.id)}`);
      return;
    }
    setPending(null);
    setError(res.error.message);
  };

  return (
    <main className="container">
      <section className={styles.column}>
        <h1 className={styles.title}>Build your market slide from Eurostat counts</h1>
        <p className={styles.line}>
          Describe what you sell and who buys it. Counts come from Eurostat with links, and nothing reaches the
          slide until you approve it.
        </p>
        <form className={styles.form} onSubmit={onSubmit}>
          <label className={styles.label} htmlFor="description">
            Your product
          </label>
          <textarea
            id="description"
            className={`field ${styles.textarea}`}
            data-testid="description-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={5}
            maxLength={1200}
            required
          />
          <div className={styles.row}>
            <div className={styles.country}>
              <label className={styles.label} htmlFor="country">
                Country
              </label>
              <select
                id="country"
                className={`field ${styles.select}`}
                data-testid="country-select"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn-primary" data-testid="start-button" disabled={pending !== null}>
              Start
            </button>
          </div>
          {error && (
            <p className="message message-bad" role="alert" data-testid="start-error">
              <CircleX size={16} aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}
        </form>
      </section>
      <StatusLine status={pending} />
    </main>
  );
}
