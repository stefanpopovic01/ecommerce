import Link from "next/link";

import styles from "./CartLink.module.css";

/**
 * The cart, drawn as a small bottle. For now it's an empty bottle linking to the cart
 * page; with the cart step it gets the item count and fills up as products are added.
 */
export function CartLink() {
  return (
    <Link href="/korpa" className={styles.cart} aria-label="Korpa">
      <svg className={styles.bottle} viewBox="0 0 22 30" aria-hidden="true" focusable="false">
        <path
          d="M8 7h6v3c3 1.2 5 3.6 5 7v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-8c0-3.4 2-5.8 5-7Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <rect x="7" y="2" width="8" height="5" rx="1.2" fill="currentColor" />
      </svg>
    </Link>
  );
}
