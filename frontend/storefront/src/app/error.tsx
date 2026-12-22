"use client";

import Link from "next/link";
import { useEffect } from "react";

import styles from "./not-found.module.css";

/**
 * When a page can't be shown: the API is down, or something broke while rendering it.
 * Shown inside the shop's header and footer, which keep working. "Pokušajte ponovo" asks
 * for the page again without reloading the whole shop. The technical details stay in the
 * server's log and Sentry; the customer gets a plain sentence.
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error); // in the browser's console too, for whoever is debugging
  }, [error]);

  return (
    <main className={`rose-light ${styles.page}`}>
      <div className={styles.content}>
        <h1 className={styles.title}>Stranicu trenutno ne možemo da prikažemo</h1>
        <p className={styles.lead}>Nešto nije u redu na našoj strani. Pokušajte ponovo za koji trenutak.</p>
        <div className={styles.actions}>
          <button type="button" onClick={reset} className={`${styles.button} ${styles.primary}`}>
            Pokušajte ponovo
          </button>
          <Link href="/" className={`${styles.button} ${styles.secondary}`}>
            Početna strana
          </Link>
        </div>
      </div>
    </main>
  );
}
