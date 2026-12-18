"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";

import styles from "@/app/nalog/account.module.css";
import { browserApi } from "@/lib/api/browser";
import type { components } from "@/lib/api/schema";
import { type FieldErrors, readFieldErrors } from "@/lib/checkout";
import { localPhone } from "@/lib/format";

import { AddressFields, readAddress } from "./AddressFields";
import { FormField } from "./FormField";
import type { SavedAddress } from "./useSavedAddresses";

type Props = {
  address?: SavedAddress; // editing this one; without it, a new address
  onDone: () => void; // saved: the list loads again
  onCancel: () => void;
};

/**
 * Adding or editing a saved address. The fields are checkout's own (AddressFields), so a
 * saved address and a typed one look the same. Only Serbia: the shop delivers nowhere else.
 */
export function AddressForm({ address, onDone, onCancel }: Props) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [fieldErrors]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const body = {
      ...readAddress(data, "shipping"),
      label: String(data.get("label") ?? "").trim(),
      phone: String(data.get("phone") ?? "").trim(),
      is_default_shipping: data.get("is_default_shipping") === "on",
      is_default_billing: data.get("is_default_billing") === "on",
    };
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      const { data: saved, error: refusal, response } = address
        ? await browserApi.PATCH("/api/auth/addresses/{id}/", { params: { path: { id: address.id } }, body })
        : // The generated type lists id and the dates as required even in a request (they're
          // read-only: the server fills them in), so it's told what this body really is.
          await browserApi.POST("/api/auth/addresses/", { body: body as components["schemas"]["Address"] });
      if (saved) {
        onDone();
        return;
      }
      if (response.status === 400 && refusal && typeof refusal === "object" && "detail" in refusal) {
        setError("Možete sačuvati najviše 10 adresa. Obrišite neku koju više ne koristite.");
      } else if (response.status === 400) {
        // The same names as checkout's fields, so its messages fit here too.
        setFieldErrors(readFieldErrors(refusal, "shipping_address"));
        setError("Proverite označena polja.");
      } else {
        setError("Adresa nije sačuvana. Pokušajte ponovo.");
      }
    } catch {
      setError("Adresa nije sačuvana. Proverite vezu sa internetom.");
    }
    setSaving(false);
  }

  return (
    <form ref={form} className={`${styles.form} ${styles.addressForm}`} onSubmit={save}>
      <FormField
        label="Naziv"
        name="label"
        maxLength={150}
        defaultValue={address?.label ?? ""}
        hint="Na primer Kuća ili Posao, da je lakše prepoznate."
      />
      <AddressFields section="shipping" errors={fieldErrors} defaults={address} />
      <FormField
        label="Telefon"
        name="phone"
        type="tel"
        autoComplete="tel"
        maxLength={32}
        defaultValue={localPhone(address?.phone)}
        hint="Ako se razlikuje od telefona na nalogu."
        error={fieldErrors["shipping_address.phone"]}
      />
      <label className={styles.check}>
        <input type="checkbox" name="is_default_shipping" defaultChecked={address?.is_default_shipping} />
        Podrazumevana adresa za dostavu
      </label>
      <label className={styles.check}>
        <input type="checkbox" name="is_default_billing" defaultChecked={address?.is_default_billing} />
        Podrazumevana adresa za račun
      </label>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" className={styles.button} aria-disabled={saving}>
          {saving ? "Čuvam…" : "Sačuvaj adresu"}
        </button>
        <button type="button" className={styles.linkButton} onClick={onCancel}>
          Odustani
        </button>
      </div>
    </form>
  );
}
