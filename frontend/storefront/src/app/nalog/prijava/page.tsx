import type { Metadata } from "next";

import { AccountBenefits } from "@/components/AccountBenefits";
import { LoginForm } from "@/components/LoginForm";

import styles from "../auth.module.css";

export const metadata: Metadata = {
  title: "Prijava",
  robots: { index: false },
};

/** Static: the form talks to the API from the browser, and ?posle= is read there too. */
export default function LoginPage() {
  return (
    <main className={`page-width ${styles.page}`}>
      <div className={styles.main}>
        <h1 className={styles.title}>Prijava</h1>
        <p className={styles.lead}>Prijavite se da vidite porudžbine i poručujete brže.</p>
        <LoginForm />
      </div>
      <AccountBenefits />
    </main>
  );
}
