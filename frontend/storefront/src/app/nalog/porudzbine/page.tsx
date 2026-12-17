import type { Metadata } from "next";

import { CustomerOrders } from "@/components/CustomerOrders";

import styles from "../account.module.css";

export const metadata: Metadata = {
  title: "Porudžbine",
  robots: { index: false },
};

export default function OrdersPage() {
  return (
    <main className={`page-width ${styles.page}`}>
      <CustomerOrders />
    </main>
  );
}
