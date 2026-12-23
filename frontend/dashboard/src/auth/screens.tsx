// The full-page screens for the states that aren't "a staff member is logged in".
import type { ReactNode } from "react";

import styles from "./screens.module.css";
import { useStaff } from "./staff";

/** The centred layout these screens and the login page share. */
export function CenteredScreen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className={styles.screen}>
      <title>{`${title} – Odsjaj panel`}</title>
      <div className={styles.box}>
        <p className={styles.brand}>Odsjaj panel</p>
        <div className={styles.panel}>
          <h1>{title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}

/** Before /api/staff/me/ answers, on the login page: just the brand, nothing to read yet. */
export function LoadingScreen() {
  return (
    <main className={styles.screen} aria-busy="true">
      <p className={`${styles.brand} ${styles.loading}`}>Odsjaj panel</p>
    </main>
  );
}

/** 403: logged in, but as a customer. Their login stays theirs; they can log out here. */
export function NoAccessScreen() {
  const { logOut } = useStaff();
  return (
    <CenteredScreen title="Ovaj nalog nema pristup panelu">
      <p className={styles.text}>
        Panel je samo za zaposlene. Ako ste zaposleni, prijavite se nalogom na koji ste dobili pozivnicu.
      </p>
      <button type="button" className="button" onClick={() => void logOut()}>
        Odjavi se
      </button>
    </CenteredScreen>
  );
}

/** No answer from the API: not a login problem, so the login page would only mislead. */
export function UnreachableScreen() {
  const { reload } = useStaff();
  return (
    <CenteredScreen title="Server trenutno ne odgovara">
      <p className={styles.text}>
        Proverite vezu sa internetom. Ako je veza u redu, server je verovatno privremeno nedostupan.
      </p>
      <button type="button" className="button button-primary" onClick={() => void reload()}>
        Pokušaj ponovo
      </button>
    </CenteredScreen>
  );
}
