import type { Metadata } from "next";

import { VerifyEmail } from "@/components/VerifyEmail";

import styles from "../auth.module.css";

export const metadata: Metadata = {
  title: "Potvrda email adrese",
  robots: { index: false },
};

export default function VerifyEmailPage() {
  return (
    <main className={`rose-light ${styles.page}`}>
      <div className={styles.card}>
        <h1 className={styles.title}>Potvrda email adrese</h1>
        <VerifyEmail />
      </div>
    </main>
  );
}
