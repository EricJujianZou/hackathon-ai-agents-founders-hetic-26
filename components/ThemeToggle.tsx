"use client";
// Light is the default. The choice is stored in localStorage "theme" and set on
// <html data-theme> before paint by the script in app/layout.tsx. Both icons
// render and CSS shows the one for the current theme, so the server HTML and
// the first client render match.
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import styles from "./ThemeToggle.module.css";

export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.getAttribute("data-theme") === "dark");
  }, []);

  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.setAttribute("data-theme", next ? "dark" : "light");
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {
      // Private mode: the choice lasts for this page only.
    }
  };

  return (
    <button
      type="button"
      className={`btn ${styles.toggle}`}
      aria-label="Dark mode"
      aria-pressed={dark}
      onClick={toggle}
      data-testid="theme-toggle"
    >
      <Moon className={styles.moon} size={16} aria-hidden="true" />
      <Sun className={styles.sun} size={16} aria-hidden="true" />
    </button>
  );
}
