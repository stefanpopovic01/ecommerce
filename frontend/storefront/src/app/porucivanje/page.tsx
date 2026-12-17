import type { Metadata } from "next";

import { Checkout } from "@/components/Checkout";
import { api } from "@/lib/api/server";

import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Poručivanje",
  // Of no use in search results: it's only ever reached from the cart.
  robots: { index: false },
};

// The shipping methods are the same for every visitor, so the page is built once and
// refreshed at most every minute, like the home page. Checkout itself re-reads the
// method on the server, so a method switched off in that minute is refused, not charged.
export const revalidate = 60;

/**
 * Checkout. The page around the form is rendered on the server with the shipping methods;
 * the cart and the totals are the visitor's own, so the Checkout component loads them in
 * the browser (see "The cart lives in the browser" in docs/decisions.md).
 */
export default async function CheckoutPage() {
  const { data: methods, response } = await api.GET("/api/shipping-methods/");
  if (!methods) {
    throw new Error(`GET /api/shipping-methods/ failed with ${response.status}`);
  }

  return (
    <main className={`page-width ${styles.page}`}>
      <h1 className={styles.title}>Poručivanje</h1>
      <Checkout methods={methods} />
    </main>
  );
}
