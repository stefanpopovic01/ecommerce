"use client";

import { type FormEvent, useState } from "react";

import styles from "@/app/nalog/account.module.css";
import { browserApi } from "@/lib/api/browser";

import type { User } from "./AccountProvider";
import { PasswordField } from "./PasswordField";

type Props = {
  user: User;
  onDeleted: () => void; // the account page shows "obrisan" and stops guarding the login
};

const STAFF_MESSAGE = "Nalog osoblja može da obriše samo administrator prodavnice.";

/**
 * Deleting the account, behind two steps: a button that opens the confirmation, then the
 * password (or, for a Google account without one, a link sent by email, since there's no
 * password to prove it's really them).
 */
export function DeleteAccount({ user, onDeleted }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | undefined>();

  async function deleteWithPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setPasswordError(undefined);
    try {
      const password = String(new FormData(event.currentTarget).get("password"));
      // The generated schema has no body for DELETE (drf-spectacular leaves DELETE bodies
      // out), but the API reads the password from it (MeView.destroy in accounts/views.py).
      const { response } = await browserApi.DELETE("/api/auth/me/", {
        body: { password } as unknown as undefined,
      });
      if (response.status === 204) {
        onDeleted();
        return;
      }
      if (response.status === 400) setPasswordError("Lozinka nije tačna.");
      else if (response.status === 403) setError(STAFF_MESSAGE);
      else if (response.status === 429) setError("Previše pokušaja. Sačekajte malo pa pokušajte ponovo.");
      else setError("Nalog nije obrisan. Pokušajte ponovo.");
    } catch {
      setError("Nalog nije obrisan. Proverite vezu sa internetom.");
    }
    setBusy(false);
  }

  async function sendLink() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { response } = await browserApi.POST("/api/auth/me/delete/request/", {});
      if (response.ok) setLinkSent(true);
      else if (response.status === 403) setError(STAFF_MESSAGE);
      else if (response.status === 429) setError("Link smo nedavno poslali. Sačekajte malo pa pokušajte ponovo.");
      else setError("Link nije poslat. Pokušajte ponovo.");
    } catch {
      setError("Link nije poslat. Proverite vezu sa internetom.");
    }
    setBusy(false);
  }

  return (
    <div className={styles.form}>
      <p className={styles.muted}>
        Brišu se nalog, sačuvane adrese i korpa. Porudžbine ostaju sačuvane bez veze sa nalogom, jer ih po zakonu
        čuvamo zbog računa. Brisanje ne može da se poništi.
      </p>

      {!open ? (
        <button type="button" className={styles.danger} onClick={() => setOpen(true)}>
          Obriši nalog
        </button>
      ) : user.has_password ? (
        <form className={styles.form} onSubmit={deleteWithPassword}>
          <PasswordField
            label="Za potvrdu upišite lozinku"
            name="password"
            autoComplete="current-password"
            required
            error={passwordError}
            autoFocus
          />
          <div className={styles.actions}>
            <button type="submit" className={`${styles.danger} ${styles.dangerFilled}`} aria-disabled={busy}>
              {busy ? "Brišem…" : "Trajno obriši nalog"}
            </button>
            <button type="button" className={styles.linkButton} onClick={() => setOpen(false)}>
              Odustani
            </button>
          </div>
        </form>
      ) : linkSent ? (
        <p role="status">Poslali smo link za potvrdu na {user.email}. Nalog se briše tek kada otvorite link i potvrdite.</p>
      ) : (
        <div className={styles.actions}>
          <button type="button" className={`${styles.danger} ${styles.dangerFilled}`} onClick={sendLink} aria-disabled={busy}>
            {busy ? "Šaljem…" : "Pošalji link za brisanje"}
          </button>
          <button type="button" className={styles.linkButton} onClick={() => setOpen(false)}>
            Odustani
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
