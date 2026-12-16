"use client";

import { useEffect, useState, type ReactNode } from "react";

import styles from "./SiteHeader.module.css";

/**
 * The header's outer element, and the one thing about it that needs the browser:
 * knowing whether the page has been scrolled. At the top of a page with a full-screen
 * hero the header is transparent over it; once the visitor scrolls, it turns solid.
 *
 * Everything inside (logo, categories, links) is still rendered on the server and passed
 * in as children, so it's in the HTML before any JavaScript runs.
 */
export function HeaderShell({ children }: { children: ReactNode }) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    // passive: tells the browser this listener never blocks scrolling, so it stays smooth.
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return (
    <header className={styles.header} data-scrolled={scrolled || undefined}>
      {children}
    </header>
  );
}
