"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import styles from "@/app/nalog/auth.module.css";
import { ACCOUNT_HREF, type LinkToken, takeLinkToken } from "@/lib/account";
import { browserApi } from "@/lib/api/browser";

import { useAccount } from "./AccountProvider";

type State = "ready" | "deleting" | "deleted" | "invalid" | "failed";

/**
 * The account deletion link from the email (accounts without a password). Opening the
 * page deletes nothing: an irreversible step waits for one more, deliberate click, so a
 * link opened by accident (or by an email scanner) does no harm.
 */
export function ConfirmDeletion() {
  const { logOut } = useAccount();
  const link = useRef<LinkToken | null | undefined>(undefined);
  const [state, setState] = useState<State>("ready");

  useEffect(() => {
    if (link.current === undefined) link.current = takeLinkToken();
  }, []);

  async function confirm() {
    if (state === "deleting") return;
    if (!link.current) {
      setState("invalid");
      return;
    }
    setState("deleting");
    try {
      const { response } = await browserApi.POST("/api/auth/me/delete/confirm/", { body: link.current });
      if (response.status === 204) {
        setState("deleted");
        await logOut(); // if this browser was logged in, it isn't anymore
      } else {
        setState(response.status === 400 ? "invalid" : "failed");
      }
    } catch {
      setState("failed");
    }
  }

  if (state === "deleted") {
    return (
      <div className={styles.form} role="status">
        <p>Nalog je obrisan. Vaši podaci su uklonjeni; porudžbine ostaju sačuvane bez veze sa nalogom, zbog računa.</p>
        <Link href="/" className={styles.submit}>
          Na početnu
        </Link>
      </div>
    );
  }

  if (state === "invalid") {
    return (
      <div className={styles.form} role="alert">
        <p>Link je istekao ili je već iskorišćen. Novi možete zatražiti na stranici naloga.</p>
        <Link href={ACCOUNT_HREF} className={styles.submit}>
          Na nalog
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.form}>
      <p>
        Brišu se nalog, sačuvane adrese i korpa. Porudžbine ostaju sačuvane bez veze sa nalogom, jer ih po zakonu čuvamo
        zbog računa. Brisanje ne može da se poništi.
      </p>
      {state === "failed" && (
        <p role="alert" className={styles.error}>
          Brisanje trenutno nije uspelo. Pokušajte ponovo za koji trenutak.
        </p>
      )}
      <button type="button" className={styles.submit} onClick={confirm} aria-disabled={state === "deleting"}>
        {state === "deleting" ? "Brišem…" : "Trajno obriši nalog"}
      </button>
      <Link href={ACCOUNT_HREF} className={`${styles.small} ${styles.switch}`}>
        Ipak ne, nazad na nalog
      </Link>
    </div>
  );
}
