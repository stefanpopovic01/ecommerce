"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";

import styles from "@/app/nalog/auth.module.css";
import { LOGIN_HREF } from "@/lib/account";
import { browserApi } from "@/lib/api/browser";

import { FormField } from "./FormField";

/**
 * Asks for a password reset link. The answer is the same whether an account with that
 * email exists or not (the API's own rule), so this page can't be used to find out who
 * has an account here.
 */
export function ForgotPasswordForm() {
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const email = String(new FormData(event.currentTarget).get("email")).trim();
    setSending(true);
    setError(null);
    try {
      const { response } = await browserApi.POST("/api/auth/password-reset/", { body: { email } });
      if (response.ok) {
        setSentTo(email);
      } else if (response.status === 429) {
        setError("Previše zahteva za kratko vreme. Sačekajte malo pa pokušajte ponovo.");
      } else {
        setError("Zahtev nije poslat. Proverite email adresu i pokušajte ponovo.");
      }
    } catch {
      setError("Zahtev nije poslat. Proverite vezu sa internetom.");
    }
    setSending(false);
  }

  if (sentTo) {
    return (
      <div className={styles.form} role="status">
        <p>
          Ako postoji nalog sa adresom <strong>{sentTo}</strong>, na nju smo poslali link za novu lozinku. Link važi tri
          dana.
        </p>
        <p className={styles.small}>Ne vidite mejl? Proverite i folder za neželjenu poštu.</p>
      </div>
    );
  }

  return (
    <>
      <form className={styles.form} onSubmit={send}>
        <FormField label="Email" name="email" type="email" autoComplete="email" required maxLength={254} />
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <button type="submit" className={styles.submit} aria-disabled={sending}>
          {sending ? "Šaljem…" : "Pošalji link"}
        </button>
      </form>
      <p className={`${styles.small} ${styles.switch}`}>
        Setili ste se? <Link href={LOGIN_HREF}>Prijavite se</Link>
      </p>
    </>
  );
}
