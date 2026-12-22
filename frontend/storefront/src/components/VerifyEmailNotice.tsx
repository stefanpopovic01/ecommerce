"use client";

import { useState } from "react";

import styles from "@/app/nalog/account.module.css";
import { browserApi } from "@/lib/api/browser";

/**
 * On the account page while the email isn't confirmed: say so, and offer the link again.
 * Verifying is optional (login works without it), so this informs; it doesn't block.
 */
export function VerifyEmailNotice({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed" | "wait">("idle");

  async function resend() {
    if (state === "sending") return;
    setState("sending");
    try {
      const { response } = await browserApi.POST("/api/auth/verify-email/resend/", {});
      setState(response.ok ? "sent" : response.status === 429 ? "wait" : "failed");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className={styles.notice}>
      <p>
        Potvrdite email adresu: link smo poslali na <strong>{email}</strong>.
      </p>
      {state === "sent" ? (
        <p role="status" className={styles.small}>
          Poslali smo novi link.
        </p>
      ) : (
        <button type="button" className={styles.linkButton} onClick={resend} aria-disabled={state === "sending"}>
          {state === "sending" ? "Šaljem…" : "Pošalji ponovo"}
        </button>
      )}
      {(state === "failed" || state === "wait") && (
        <p role="alert" className={styles.error}>
          {state === "wait" ? "Link smo nedavno poslali. Sačekajte malo pa pokušajte ponovo." : "Slanje nije uspelo. Pokušajte ponovo."}
        </p>
      )}
    </div>
  );
}
