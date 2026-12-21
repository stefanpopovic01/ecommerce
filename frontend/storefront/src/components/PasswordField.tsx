"use client";

import { type ComponentProps, useState } from "react";

import { FormField } from "./FormField";
import styles from "./FormField.module.css";

/** A password input with a button that shows what was typed: typos are easy to miss behind dots. */
export function PasswordField(props: Omit<ComponentProps<typeof FormField>, "type" | "action">) {
  const [shown, setShown] = useState(false);

  return (
    <FormField
      {...props}
      type={shown ? "text" : "password"}
      // Shown, it's a text input: no autocorrect, capital letters or spell check on a password.
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      action={
        // type="button": inside a form, a plain button would submit it.
        <button
          type="button"
          className={styles.action}
          aria-label={shown ? "Sakrij lozinku" : "Prikaži lozinku"}
          onClick={() => setShown(!shown)}
        >
          {shown ? "Sakrij" : "Prikaži"}
        </button>
      }
    />
  );
}
