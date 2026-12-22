import type { Metadata } from "next";

import { ConfirmDeletion } from "@/components/ConfirmDeletion";

import styles from "../auth.module.css";

export const metadata: Metadata = {
  title: "Brisanje naloga",
  robots: { index: false },
};

/** Where the account deletion email links (ACCOUNT_DELETION_PATH in accounts/services.py). */
export default function ConfirmDeletionPage() {
  return (
    <main className={`rose-light ${styles.page}`}>
      <div className={styles.card}>
        <h1 className={styles.title}>Brisanje naloga</h1>
        <ConfirmDeletion />
      </div>
    </main>
  );
}
