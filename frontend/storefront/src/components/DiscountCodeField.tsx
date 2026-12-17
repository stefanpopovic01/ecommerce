"use client";

import { type FormEvent, useState } from "react";

import styles from "./DiscountCodeField.module.css";

type Props = {
  applied: string | null; // the code as the API accepted it, or null
  checking: boolean;
  error: string | null;
  onApply: (code: string) => void;
  onRemove: () => void;
};

/**
 * The discount code in the checkout summary. Hidden behind a short link: most customers
 * have no code, and an empty code box sends people off to search for one. Its own small
 * <form>, so Enter in it applies the code instead of placing the order.
 */
export function DiscountCodeField({ applied, checking, error, onApply, onRemove }: Props) {
  const [open, setOpen] = useState(false);

  if (applied) {
    return (
      <div className={styles.applied}>
        <p>
          Kod <strong>{applied}</strong> je primenjen.
        </p>
        <button type="button" className={styles.link} onClick={onRemove}>
          Ukloni
        </button>
      </div>
    );
  }

  if (!open && !error) {
    return (
      <button type="button" className={`${styles.link} ${styles.toggle}`} onClick={() => setOpen(true)}>
        Imate kod za popust?
      </button>
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("discount_code") ?? "").trim();
    if (code && !checking) onApply(code);
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label htmlFor="discount-code" className={styles.label}>
        Kod za popust
      </label>
      <div className={styles.row}>
        <input
          id="discount-code"
          name="discount_code"
          className={styles.input}
          maxLength={50}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          // Opened by a click on the link: the cursor goes where they're about to type.
          autoFocus
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "discount-code-error" : undefined}
        />
        <button type="submit" className={styles.apply} aria-disabled={checking}>
          {checking ? "Proveravam…" : "Primeni"}
        </button>
      </div>
      {error && (
        <p id="discount-code-error" role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </form>
  );
}
