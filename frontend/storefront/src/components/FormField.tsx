import type { InputHTMLAttributes, ReactNode } from "react";

import styles from "./FormField.module.css";

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  name: string;
  error?: string;
  hint?: ReactNode; // text, or a link ("Zaboravili ste lozinku?")
  action?: ReactNode; // a small button inside the input's right end (PasswordField's "Prikaži")
};

/**
 * A labelled input with room for a hint and an error. The error is tied to the input
 * with aria-describedby and aria-invalid, so a screen reader reads it on reaching the field.
 */
export function FormField({ label, name, error, hint, action, ...input }: Props) {
  const id = `field-${name}`;
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {!input.required && <span className={styles.optional}> (nije obavezno)</span>}
      </label>
      <div className={styles.control}>
        <input
          id={id}
          name={name}
          className={action ? `${styles.input} ${styles.withAction}` : styles.input}
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
          {...input}
        />
        {action}
      </div>
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
