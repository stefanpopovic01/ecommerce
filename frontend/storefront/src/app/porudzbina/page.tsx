import type { Metadata } from "next";

import { OrderView } from "@/components/OrderView";

import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Porudžbina",
  robots: { index: false },
  // The token after # never goes into a Referer anyway; this keeps even the page's own
  // address out of what links and images on it send (docs/decisions.md, guest order token).
  referrer: "no-referrer",
};

/**
 * One guest order, opened right after checkout or from the confirmation email's link.
 * The token that opens it is after # in the address, which only the browser sees, so the
 * order is loaded there (OrderView). This page itself is the same for everyone: static.
 */
export default function OrderPage() {
  return (
    <main className={`page-width ${styles.page}`}>
      <OrderView />
    </main>
  );
}
