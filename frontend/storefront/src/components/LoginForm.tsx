"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import styles from "@/app/nalog/auth.module.css";
import { FORGOT_PASSWORD_HREF, loginErrorMessage, REGISTER_HREF } from "@/lib/account";
import { browserApi } from "@/lib/api/browser";

import { FormField } from "./FormField";
import { GoogleButton } from "./GoogleButton";
import { PasswordField } from "./PasswordField";
import { useCompleteLogin } from "./useCompleteLogin";

/** Email and password. The API sets the login cookies; the answer's body has only the user. */
export function LoginForm() {
  const completeLogin = useCompleteLogin();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function logIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const form = new FormData(event.currentTarget);
    setSending(true);
    setError(null);
    try {
      const { data, response } = await browserApi.POST("/api/auth/login/", {
        body: { email: String(form.get("email")).trim(), password: String(form.get("password")) },
      });
      if (data) {
        await completeLogin(data.user);
        return; // leaving the page: stay "sending" so the button can't be pressed again
      }
      setError(loginErrorMessage(response.status));
    } catch {
      setError(loginErrorMessage(0));
    }
    setSending(false);
  }

  return (
    <>
      <GoogleButton text="signin_with" />
      <form className={styles.form} onSubmit={logIn}>
        <FormField label="Email" name="email" type="email" autoComplete="email" required maxLength={254} />
        <PasswordField
          label="Lozinka"
          name="password"
          hint={<Link href={FORGOT_PASSWORD_HREF}>Zaboravili ste lozinku?</Link>}
          autoComplete="current-password"
          required
        />
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <button type="submit" className={styles.submit} aria-disabled={sending}>
          {sending ? "Prijavljujem…" : "Prijavi se"}
        </button>
      </form>
      <p className={`${styles.small} ${styles.switch}`}>
        Nemate nalog? <SwitchLink href={REGISTER_HREF}>Napravite ga</SwitchLink>
      </p>
    </>
  );
}

/**
 * The link to the other form keeps ?posle=, so the customer still comes back to the page
 * they started from. Read on click: the page is static, so the address is only known in
 * the browser.
 */
export function SwitchLink({ href, children }: { href: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onClick={(event) => {
        const back = new URLSearchParams(window.location.search).get("posle");
        if (back) {
          event.preventDefault();
          router.push(`${href}?posle=${encodeURIComponent(back)}`);
        }
      }}
    >
      {children}
    </Link>
  );
}
