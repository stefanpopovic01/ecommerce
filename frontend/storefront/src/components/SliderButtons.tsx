"use client";

import { useEffect, useState } from "react";

import styles from "./SliderButtons.module.css";

type Props = {
  listId: string; // the id of the scrolling list these buttons move
  prevLabel: string;
  nextLabel: string;
};

/**
 * Previous / next buttons for a row that scrolls sideways, for people with a mouse
 * (phones and trackpads can just swipe). They slide the row by one item.
 * When everything already fits, there's nothing to slide, so no buttons are shown.
 */
export function SliderButtons({ listId, prevLabel, nextLabel }: Props) {
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);

  useEffect(() => {
    const list = document.getElementById(listId);
    if (!list) return;

    function update() {
      if (!list) return;
      // 1px of slack: scroll positions can be fractions of a pixel.
      setCanGoBack(list.scrollLeft > 1);
      setCanGoForward(list.scrollLeft + list.clientWidth < list.scrollWidth - 1);
    }

    // The observer also runs once right away, so the buttons start in the right state.
    const observer = new ResizeObserver(update);
    observer.observe(list);
    list.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", update);
    };
  }, [listId]);

  function slide(direction: 1 | -1) {
    const list = document.getElementById(listId);
    const item = list?.firstElementChild;
    if (!list || !item) return;

    const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollBy({ left: direction * (item.clientWidth + gap), behavior: reduceMotion ? "auto" : "smooth" });
  }

  if (!canGoBack && !canGoForward) {
    return null;
  }

  return (
    <div className={styles.buttons}>
      <button type="button" className={styles.button} onClick={() => slide(-1)} disabled={!canGoBack}>
        <Chevron flip />
        <span className="visually-hidden">{prevLabel}</span>
      </button>
      <button type="button" className={styles.button} onClick={() => slide(1)} disabled={!canGoForward}>
        <Chevron />
        <span className="visually-hidden">{nextLabel}</span>
      </button>
    </div>
  );
}

function Chevron({ flip = false }: { flip?: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style={flip ? { rotate: "180deg" } : undefined}>
      <path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
