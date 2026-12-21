import type { Metadata } from "next";

import { AccountHome } from "@/components/AccountHome";

import styles from "./account.module.css";

export const metadata: Metadata = {
  title: "Nalog",
  robots: { index: false },
};

/** Static: everything on it is the customer's own, loaded in the browser. */
export default function AccountPage() {
  return (
    <main className={`rose-light ${styles.page}`}>
      <div className="page-width">
        <AccountHome />
      </div>
    </main>
  );
}
