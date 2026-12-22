"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import styles from "@/app/nalog/auth.module.css";
import { ACCOUNT_HREF, LOGIN_HREF, takeLinkToken } from "@/lib/account";
import { browserApi } from "@/lib/api/browser";

import { useAccount } from "./AccountProvider";

type State = "checking" | "verified" | "invalid" | "failed";

/** Confirms the email from the registration mail's link, as soon as the page opens. */
export function VerifyEmail() {
  const { user, reload } = useAccount();
  const [state, setState] = useState<State>("checking");
  const started = useRef(false); // one request, even when React runs effects twice (development)

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const link = takeLinkToken();
    if (!link) {
      setTimeout(() => setState("invalid")); // after this render, not inside it
      return;
    }
    browserApi
      .POST("/api/auth/verify-email/", { body: link })
      .then(({ response }) => {
        setState(response.ok ? "verified" : response.status === 400 ? "invalid" : "failed");
        if (response.ok) reload(); // a logged-in customer's notice on /nalog goes away
      })
      .catch(() => setState("failed"));
  }, [reload]);

  if (state === "checking") {
    return <p role="status" className={styles.lead}>Proveravamo link…</p>;
  }

  if (state === "verified") {
    return (
      <div className={styles.form} role="status">
        <p>Vaša email adresa je potvrđena. Hvala!</p>
        <Link href={user ? ACCOUNT_HREF : LOGIN_HREF} className={styles.submit}>
          {user ? "Na nalog" : "Prijavite se"}
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.form} role="alert">
      <p>
        {state === "invalid"
          ? "Link je istekao ili nije potpun. Novi link možete zatražiti na stranici naloga."
          : "Potvrda trenutno nije uspela. Osvežite stranicu za koji trenutak."}
      </p>
      <Link href={ACCOUNT_HREF} className={styles.submit}>
        Na nalog
      </Link>
    </div>
  );
}
