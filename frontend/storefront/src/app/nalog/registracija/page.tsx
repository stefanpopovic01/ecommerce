import type { Metadata } from "next";

import { RegisterForm } from "@/components/RegisterForm";

import styles from "../auth.module.css";

export const metadata: Metadata = {
  title: "Novi nalog",
  robots: { index: false },
};

export default function RegisterPage() {
  return (
    <main className={`rose-light ${styles.page}`}>
      <div className={styles.card}>
        <h1 className={styles.title}>Novi nalog</h1>
        <p className={styles.lead}>Za poručivanje nalog nije potreban, ali sa njim je brže.</p>
        <RegisterForm />
      </div>
    </main>
  );
}
