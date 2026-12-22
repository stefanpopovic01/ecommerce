"use client";

import Script from "next/script";
import { useRef, useState } from "react";

import styles from "@/app/nalog/auth.module.css";
import { browserApi } from "@/lib/api/browser";

import { useCompleteLogin } from "./useCompleteLogin";

const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

// Google wants initialize() once per page load, not once per button. The button that's on
// screen now puts its own handler here, and the one callback passes the token to it.
let initialized = false;
let onCredential: ((response: { credential: string }) => void) | null = null;

// The small part of Google Identity Services (gsi/client) used here.
type GoogleId = {
  initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void;
  renderButton: (parent: HTMLElement, options: Record<string, string | number>) => void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

/**
 * "Prijavite se uz Google" on the login and registration pages. Google's own button: it
 * opens Google's popup and hands back a signed token (credential), which the API checks
 * with Google (GoogleLoginSerializer) before logging the customer in, or making their
 * account the first time. After that it's the same as a password login, cart merge included.
 *
 * The script comes from Google, so it loads only on these two pages (and the CSP allows
 * exactly Google's gsi addresses, see next.config.ts). Without a client ID: no button.
 */
export function GoogleButton({ text }: { text: "signin_with" | "signup_with" }) {
  const completeLogin = useCompleteLogin();
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  if (!clientId) return null;

  async function logIn({ credential }: { credential: string }) {
    setError(null);
    try {
      const { data, response } = await browserApi.POST("/api/auth/google/", { body: { credential } });
      if (data) {
        await completeLogin(data.user);
      } else if (response.status === 403) {
        setError("Ovaj nalog je isključen. Pišite nam ako mislite da je greška.");
      } else if (response.status === 429) {
        setError("Previše pokušaja prijave. Sačekajte malo pa pokušajte ponovo.");
      } else {
        setError("Prijava preko Google naloga nije uspela. Pokušajte ponovo.");
      }
    } catch {
      setError("Prijava nije uspela. Proverite vezu sa internetom.");
    }
  }

  // onReady runs when the script has loaded, and again each time this page is opened
  // later in the visit (the script itself loads once).
  function draw() {
    const google = window.google?.accounts.id;
    if (!google || !container.current || !clientId) return;
    onCredential = logIn;
    if (!initialized) {
      google.initialize({ client_id: clientId, callback: (response) => onCredential?.(response) });
      initialized = true;
    }
    google.renderButton(container.current, {
      type: "standard",
      theme: "outline",
      size: "large",
      shape: "pill",
      text,
      locale: "sr-Latn",
      width: Math.min(container.current.offsetWidth, 400), // Google allows at most 400px
    });
  }

  return (
    <>
      <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" onReady={draw} />
      <div ref={container} className={styles.google} />
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <p className={styles.or}>ili</p>
    </>
  );
}
