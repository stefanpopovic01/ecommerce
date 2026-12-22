import type { Metadata } from "next";

import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";

import styles from "../auth.module.css";

export const metadata: Metadata = {
  title: "Zaboravljena lozinka",
  robots: { index: false },
};

export default function ForgotPasswordPage() {
  return (
    <main className={`rose-light ${styles.page}`}>
      <div className={styles.card}>
        <h1 className={styles.title}>Zaboravljena lozinka</h1>
        <p className={styles.lead}>Upišite email naloga i poslaćemo Vam link za novu lozinku.</p>
        <ForgotPasswordForm />
      </div>
    </main>
  );
}
