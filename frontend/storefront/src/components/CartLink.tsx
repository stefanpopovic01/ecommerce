"use client";

import { useId } from "react";

import { useCart } from "./CartProvider";
import styles from "./CartLink.module.css";

// How full the bottle looks: empty with nothing in the cart, then fuller with each
// item, up to nearly full at four. The number next to it gives the exact count.
function fillLevel(count: number) {
  return count === 0 ? 0 : Math.min(0.3 + count * 0.15, 0.9);
}

/**
 * The cart, drawn as a small bottle that fills up as products are added, with the item
 * count beside it. Nothing changes until the cart has loaded, so it never flashes a 0.
 * It opens the cart drawer; there's no cart page.
 */
export function CartLink() {
  const { cart, openDrawer } = useCart();
  const count = cart?.item_count ?? 0;
  const clipId = useId(); // one bottle per page, but ids in SVG must still be unique

  return (
    <button
      type="button"
      className={styles.cart}
      aria-haspopup="dialog"
      aria-label={count > 0 ? `Korpa, broj proizvoda: ${count}` : "Korpa"}
      onClick={openDrawer}
    >
      <svg className={styles.bottle} viewBox="0 0 22 30" aria-hidden="true" focusable="false">
        <clipPath id={clipId}>
          <path d="M8 7h6v3c3 1.2 5 3.6 5 7v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-8c0-3.4 2-5.8 5-7Z" />
        </clipPath>
        {/* The liquid: a rectangle the size of the bottle's body, cut to its shape and
            squeezed from the top by --fill. CSS animates the change. */}
        <rect
          className={styles.liquid}
          style={{ "--fill": fillLevel(count) } as React.CSSProperties}
          x="0"
          y="10"
          width="22"
          height="18"
          clipPath={`url(#${clipId})`}
        />
        <path
          d="M8 7h6v3c3 1.2 5 3.6 5 7v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-8c0-3.4 2-5.8 5-7Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <rect x="7" y="2" width="8" height="5" rx="1.2" fill="currentColor" />
      </svg>
      {count > 0 && (
        // key: a new count is a new element, so the small pop plays again
        <span key={count} className={styles.count} aria-hidden="true">
          {count}
        </span>
      )}
    </button>
  );
}
