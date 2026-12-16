"use client";

import { type ReactNode, useEffect, useRef } from "react";

import styles from "./Reveal.module.css";

type Props = {
  children: ReactNode;
  className?: string;
};

/**
 * Fades its content in and lifts it slightly the first time it scrolls into view. Inside,
 * elements marked data-reveal-item (product and category cards) follow one after another.
 *
 * The server sends everything visible; only here, in the browser, is a section hidden, and
 * only if it's still below the screen. So if JavaScript fails, nothing stays invisible, and
 * what's already on screen doesn't flash. Visitors who turned off animations in their
 * system settings see the page as it is.
 */
export function Reveal({ children, className = "" }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    if (element.getBoundingClientRect().top < window.innerHeight) {
      return; // already on screen (or above it, after "back"): leave it alone
    }

    // A class straight on the element, not React state: nothing else on the page needs
    // to know, so there's no reason to re-render.
    element.classList.add(styles.hidden);

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          element.classList.remove(styles.hidden);
          observer.disconnect(); // once: scrolling back up doesn't replay it
        }
      },
      // Starts when the top is a little way into the screen, not at the very bottom edge,
      // so the movement is seen.
      { rootMargin: "0px 0px -12% 0px" },
    );
    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={`${styles.reveal} ${className}`}>
      {children}
    </div>
  );
}
