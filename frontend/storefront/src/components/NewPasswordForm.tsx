"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";

import styles from "@/app/nalog/auth.module.css";
import { FORGOT_PASSWORD_HREF, LOGIN_HREF, type LinkToken, takeLinkToken } from "@/lib/account";
import { browserApi } from "@/lib/api/browser";

import { PasswordField } from "./PasswordField";

type Result = "done" | "link-invalid" | null;

/**
 * The new password, from the emailed reset link. Setting it ends every login of this
 * account everywhere (the backend revokes all earlier tokens), so the customer logs in
 * again with the new one.
 */
export function NewPasswordForm() {
  // undefined: not read yet; null: the address had no link in it.
  const link = useRef<LinkToken | null | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | undefined>();

  // Read once and taken out of the address bar. The ref keeps it when React runs this twice (development).
  useEffect(() => {
    if (link.current === undefined) link.current = takeLinkToken();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const data = new FormData(event.currentTarget);
    setError(null);
    setPasswordError(undefined);
    if (!link.current) {
      setResult("link-invalid");
      return;
    }
    if (data.get("password") !== data.get("password_repeat")) {
      setPasswordError("Lozinke se ne poklapaju.");
      return;
    }
    setSending(true);
    try {
      const { response, error: refusal } = await browserApi.POST("/api/auth/password-reset/confirm/", {
        body: { ...link.current, password: String(data.get("password")) },
      });
      if (response.ok) {
        setResult("done");
      } else if (response.status === 400) {
        // Both a bad link and a weak password come back as one list of messages; the
        // backend's own wording tells them apart (PasswordResetConfirmSerializer).
        const text = JSON.stringify(refusal ?? "");
        if (text.includes("reset link")) setResult("link-invalid");
        else setPasswordError("Lozinka je preslaba. Izaberite dužu i manje predvidivu, koja ne liči na Vaše ime ili email.");
      } else {
        setError("Lozinka nije promenjena. Pokušajte ponovo za koji trenutak.");
      }
    } catch {
      setError("Lozinka nije promenjena. Proverite vezu sa internetom.");
    }
    setSending(false);
  }

  if (result === "done") {
    return (
      <div className={styles.form} role="status">
        <p>Lozinka je promenjena, a na svim drugim uređajima ste odjavljeni. Prijavite se novom lozinkom.</p>
        <Link href={LOGIN_HREF} className={styles.submit}>
          Prijavite se
        </Link>
      </div>
    );
  }

  if (result === "link-invalid") {
    return (
      <div className={styles.form} role="alert">
        <p>Link je istekao ili je već iskorišćen. Zatražite novi, važi tri dana.</p>
        <Link href={FORGOT_PASSWORD_HREF} className={styles.submit}>
          Zatraži novi link
        </Link>
      </div>
    );
  }

  return (
    <form className={styles.form} onSubmit={save}>
      <PasswordField
        label="Nova lozinka"
        name="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="Najmanje 8 znakova."
        error={passwordError}
      />
      <PasswordField label="Ponovite lozinku" name="password_repeat" autoComplete="new-password" required />
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <button type="submit" className={styles.submit} aria-disabled={sending}>
        {sending ? "Čuvam…" : "Sačuvaj lozinku"}
      </button>
    </form>
  );
}
