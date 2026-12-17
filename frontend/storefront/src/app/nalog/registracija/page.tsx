import type { Metadata } from "next";

import { AccountBenefits } from "@/components/AccountBenefits";
import { RegisterForm } from "@/components/RegisterForm";

import styles from "../auth.module.css";

export const metadata: Metadata = {
  title: "Novi nalog",
  robots: { index: false },
};

export default function RegisterPage() {
  return (
    <main className={`page-width ${styles.page}`}>
      <div className={styles.main}>
        <h1 className={styles.title}>Novi nalog</h1>
        <p className={styles.lead}>Za poručivanje nalog nije potreban, ali sa njim je brže.</p>
        <RegisterForm />
      </div>
      <AccountBenefits />
    </main>
  );
}
