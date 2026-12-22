"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";

import styles from "@/app/nalog/auth.module.css";
import { LOGIN_HREF, registerFieldErrors } from "@/lib/account";
import { browserApi } from "@/lib/api/browser";
import type { FieldErrors } from "@/lib/checkout";

import { FormField } from "./FormField";
import { GoogleButton } from "./GoogleButton";
import { SwitchLink } from "./LoginForm";
import { PasswordField } from "./PasswordField";
import { useCompleteLogin } from "./useCompleteLogin";

/** A new customer account. Registering logs the customer in at once (docs/decisions.md). */
export function RegisterForm() {
  const completeLogin = useCompleteLogin();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const form = useRef<HTMLFormElement>(null);

  // After the API refused some fields, take the customer to the first one.
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [fieldErrors]);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    setError(null);
    setFieldErrors({});
    // Checked only here: the API takes one password, the second is to catch a typo.
    if (data.get("password") !== data.get("password_repeat")) {
      setFieldErrors({ password_repeat: "Lozinke se ne poklapaju." });
      return;
    }
    setSending(true);
    try {
      const { data: created, error: refusal, response } = await browserApi.POST("/api/auth/register/", {
        body: {
          first_name: text("first_name"),
          last_name: text("last_name"),
          email: text("email"),
          password: String(data.get("password")), // as typed: spaces can be part of a password
        },
      });
      if (created) {
        await completeLogin(created.user);
        return; // leaving the page
      }
      if (response.status === 400) {
        setFieldErrors(registerFieldErrors(refusal));
        setError("Proverite označena polja.");
      } else if (response.status === 429) {
        setError("Previše pokušaja za kratko vreme. Sačekajte malo pa pokušajte ponovo.");
      } else {
        setError("Nalog trenutno nije napravljen. Pokušajte ponovo za koji trenutak.");
      }
    } catch {
      setError("Nalog nije napravljen. Proverite vezu sa internetom i pokušajte ponovo.");
    }
    setSending(false);
  }

  return (
    <>
      <GoogleButton text="signup_with" />
      <form ref={form} className={styles.form} onSubmit={register}>
        <div className={styles.pair}>
          <FormField
            label="Ime"
            name="first_name"
            autoComplete="given-name"
            required
            maxLength={150}
            error={fieldErrors.first_name}
          />
          <FormField
            label="Prezime"
            name="last_name"
            autoComplete="family-name"
            required
            maxLength={150}
            error={fieldErrors.last_name}
          />
        </div>
        <FormField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          error={fieldErrors.email}
        />
        <PasswordField
          label="Lozinka"
          name="password"
          autoComplete="new-password"
          required
          minLength={8}
          hint="Najmanje 8 znakova."
          error={fieldErrors.password}
        />
        <PasswordField
          label="Ponovite lozinku"
          name="password_repeat"
          autoComplete="new-password"
          required
          error={fieldErrors.password_repeat}
        />
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <button type="submit" className={styles.submit} aria-disabled={sending}>
          {sending ? "Pravim nalog…" : "Napravi nalog"}
        </button>
        <p className={styles.small}>
          Pravljenjem naloga prihvatate <Link href="/privatnost">Politiku privatnosti</Link>.
        </p>
      </form>
      <p className={`${styles.small} ${styles.switch}`}>
        Već imate nalog? <SwitchLink href={LOGIN_HREF}>Prijavite se</SwitchLink>
      </p>
    </>
  );
}
