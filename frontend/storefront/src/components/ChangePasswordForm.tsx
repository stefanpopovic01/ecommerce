"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";

import styles from "@/app/nalog/account.module.css";
import { FORGOT_PASSWORD_HREF } from "@/lib/account";
import { browserApi } from "@/lib/api/browser";
import type { FieldErrors } from "@/lib/checkout";

import type { User } from "./AccountProvider";
import { PasswordField } from "./PasswordField";

/**
 * Changing the password. The API logs the account out everywhere else and gives this
 * browser a fresh login in its cookies, so the customer stays logged in here.
 * An account made with Google has no password yet: it sets one through the reset link.
 */
export function ChangePasswordForm({ user }: { user: User }) {
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  if (!user.has_password) {
    return (
      <p className={styles.muted}>
        Prijavljujete se preko Google naloga, pa lozinku još nemate. Možete je postaviti preko stranice{" "}
        <Link href={FORGOT_PASSWORD_HREF}>Zaboravljena lozinka</Link>.
      </p>
    );
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setDone(false);
    setError(null);
    setFieldErrors({});
    if (data.get("new_password") !== data.get("new_password_repeat")) {
      setFieldErrors({ new_password_repeat: "Lozinke se ne poklapaju." });
      return;
    }
    setSaving(true);
    try {
      const { response, error: refusal } = await browserApi.POST("/api/auth/password-change/", {
        body: { old_password: String(data.get("old_password")), new_password: String(data.get("new_password")) },
      });
      if (response.ok) {
        setDone(true);
        form.reset(); // passwords shouldn't stay in the fields
      } else if (response.status === 400) {
        const body = (refusal ?? {}) as Record<string, unknown>;
        const errors: FieldErrors = {};
        if ("old_password" in body) errors.old_password = "Trenutna lozinka nije tačna.";
        if ("new_password" in body) {
          errors.new_password = JSON.stringify(body.new_password).includes("different")
            ? "Nova lozinka mora da se razlikuje od trenutne."
            : "Lozinka je preslaba. Izaberite dužu i manje predvidivu, koja ne liči na Vaše ime ili email.";
        }
        setFieldErrors(errors);
      } else if (response.status === 429) {
        setError("Previše pokušaja za kratko vreme. Sačekajte malo pa pokušajte ponovo.");
      } else {
        setError("Lozinka nije promenjena. Pokušajte ponovo.");
      }
    } catch {
      setError("Lozinka nije promenjena. Proverite vezu sa internetom.");
    }
    setSaving(false);
  }

  return (
    <form className={styles.form} onSubmit={save}>
      <PasswordField
        label="Trenutna lozinka"
        name="old_password"
        autoComplete="current-password"
        required
        error={fieldErrors.old_password}
      />
      <PasswordField
        label="Nova lozinka"
        name="new_password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="Najmanje 8 znakova."
        error={fieldErrors.new_password}
      />
      <PasswordField
        label="Ponovite novu lozinku"
        name="new_password_repeat"
        autoComplete="new-password"
        required
        error={fieldErrors.new_password_repeat}
      />
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <button type="submit" className={styles.button} aria-disabled={saving}>
        {saving ? "Čuvam…" : "Promeni lozinku"}
      </button>
      <p role="status" className={styles.saved}>
        {done && "Lozinka je promenjena. Na svim drugim uređajima ste odjavljeni."}
      </p>
    </form>
  );
}
