import type { Metadata } from "next";

import { CustomerOrderView } from "@/components/CustomerOrderView";

import styles from "../../account.module.css";

export const metadata: Metadata = {
  title: "Porudžbina",
  robots: { index: false },
};

/**
 * The address order emails send customers to (CUSTOMER_ORDERS_PATH in orders/emails.py).
 * The server only passes the number on: the order is the customer's own, so it's loaded
 * in the browser with their login.
 */
export default async function CustomerOrderPage({ params }: PageProps<"/nalog/porudzbine/[broj]">) {
  const { broj } = await params;
  return (
    <main className={`rose-light ${styles.page}`}>
      <div className="page-width">
        <CustomerOrderView orderNumber={broj} />
      </div>
    </main>
  );
}
