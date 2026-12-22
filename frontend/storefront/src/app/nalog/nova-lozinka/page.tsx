import type { Metadata } from "next";

import { NewPasswordForm } from "@/components/NewPasswordForm";

import styles from "../auth.module.css";

export const metadata: Metadata = {
  title: "Nova lozinka",
  robots: { index: false },
};

export default function NewPasswordPage() {
  return (
    <main className={`rose-light ${styles.page}`}>
      <div className={styles.card}>
        <h1 className={styles.title}>Nova lozinka</h1>
        <p className={styles.lead}>Izaberite novu lozinku za svoj nalog.</p>
        <NewPasswordForm />
      </div>
    </main>
  );
}
