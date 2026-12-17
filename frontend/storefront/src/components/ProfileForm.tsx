"use client";

import { type FormEvent, useState } from "react";

import styles from "@/app/nalog/account.module.css";
import { browserApi } from "@/lib/api/browser";

import { type User, useAccount } from "./AccountProvider";
import { FormField } from "./FormField";

/** "+381601234567" as Serbians write it: "0601234567". The API takes either. */
function localPhone(phone: string | undefined) {
  return phone?.startsWith("+381") ? `0${phone.slice(4)}` : (phone ?? "");
}

/**
 * Name and phone. The email can't be changed here: it's how the customer logs in, and
 * changing it safely needs a confirmation sent to the new address, which the API doesn't
 * offer yet.
 */
export function ProfileForm({ user }: { user: User }) {
  const { updated } = useAccount();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [phoneError, setPhoneError] = useState<string | undefined>();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    setSaving(true);
    setMessage(null);
    setPhoneError(undefined);
    try {
      const { data: saved, error, response } = await browserApi.PATCH("/api/auth/me/", {
        body: { first_name: text("first_name"), last_name: text("last_name"), phone: text("phone") },
      });
      if (saved) {
        updated(saved);
        setMessage({ text: "Sačuvano.", failed: false });
      } else if (response.status === 400 && error && typeof error === "object" && "phone" in error) {
        setPhoneError("Unesite ispravan broj telefona, npr. 060 123 4567.");
      } else {
        setMessage({ text: "Promene nisu sačuvane. Pokušajte ponovo.", failed: true });
      }
    } catch {
      setMessage({ text: "Promene nisu sačuvane. Proverite vezu sa internetom.", failed: true });
    }
    setSaving(false);
  }

  return (
    <form className={styles.form} onSubmit={save}>
      <FormField label="Ime" name="first_name" autoComplete="given-name" required maxLength={150} defaultValue={user.first_name} />
      <FormField label="Prezime" name="last_name" autoComplete="family-name" required maxLength={150} defaultValue={user.last_name} />
      <FormField
        label="Telefon"
        name="phone"
        type="tel"
        autoComplete="tel"
        maxLength={32}
        defaultValue={localPhone(user.phone)}
        hint="Popunjava se sam pri poručivanju."
        error={phoneError}
      />
      <div>
        <p className={styles.small}>Email</p>
        <p>{user.email}</p>
      </div>
      <button type="submit" className={styles.button} aria-disabled={saving}>
        {saving ? "Čuvam…" : "Sačuvaj"}
      </button>
      {/* role="status": "Sačuvano." is read out without moving focus. */}
      <p role="status" className={message?.failed ? styles.error : styles.saved}>
        {message?.text}
      </p>
    </form>
  );
}
