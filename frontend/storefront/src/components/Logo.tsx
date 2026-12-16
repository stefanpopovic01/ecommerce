import { shop } from "@/config/shop";

import styles from "./Logo.module.css";

/**
 * The wordmark: a rose drop of serum with a glint of light on it, and the shop's name.
 * The name is real text (set in the brand font), so it stays sharp, is read by screen
 * readers and changes with shop.ts.
 */
export function Logo() {
  return (
    <span className={styles.logo}>
      <svg className={styles.drop} viewBox="0 0 20 28" aria-hidden="true" focusable="false">
        <path d="M10 1.5C10 1.5 2 11.6 2 18a8 8 0 0 0 16 0C18 11.6 10 1.5 10 1.5Z" fill="var(--color-decor)" />
        <path d="M6.2 17.5a4 4 0 0 0 2.6 4.4" fill="none" stroke="var(--color-background)" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <span className={styles.name}>{shop.name.toLowerCase()}</span>
    </span>
  );
}
