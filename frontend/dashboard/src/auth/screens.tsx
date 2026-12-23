// The full-page screens for the states that aren't "a staff member is logged in".
// Plain for now; they get the panel's look in step 3.
import { useStaff } from "./staff";

export function LoadingScreen() {
  return (
    <main className="screen" aria-busy="true">
      <p>Učitavanje…</p>
    </main>
  );
}

/** 403: logged in, but as a customer. Their login stays theirs; they can log out here. */
export function NoAccessScreen() {
  const { logOut } = useStaff();
  return (
    <main className="screen">
      <h1>Ovaj nalog nema pristup panelu</h1>
      <p>Panel je samo za zaposlene. Ako ste zaposleni, prijavite se nalogom na koji ste dobili pozivnicu.</p>
      <button type="button" onClick={() => void logOut()}>
        Odjavi se
      </button>
    </main>
  );
}

/** No answer from the API: not a login problem, so the login page would only mislead. */
export function UnreachableScreen() {
  const { reload } = useStaff();
  return (
    <main className="screen">
      <h1>Server trenutno ne odgovara</h1>
      <p>Proverite vezu sa internetom. Ako je veza u redu, server je verovatno privremeno nedostupan.</p>
      <button type="button" onClick={() => void reload()}>
        Pokušaj ponovo
      </button>
    </main>
  );
}
