import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router";

import { CenteredScreen, LoadingScreen, NoAccessScreen } from "../auth/screens";
import { useStaff } from "../auth/staff";
import { api } from "../lib/api/client";
import { pathAfterLogin } from "../paths";

import styles from "./LoginPage.module.css";

function loginErrorMessage(status: number) {
  if (status === 401) {
    // The same answer for a wrong password, an unknown email and a deactivated account:
    // the API doesn't say which, so nobody can use this form to test which emails exist.
    return "Pogrešan email ili lozinka.";
  }
  if (status === 429) {
    return "Previše pokušaja prijave. Sačekajte malo pa pokušajte ponovo.";
  }
  return "Prijava trenutno nije uspela. Pokušajte ponovo.";
}

export function LoginPage() {
  const { state, reload } = useStaff();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // Already logged in (or just did): straight to where they were going.
  if (state.status === "staff") return <Navigate to={pathAfterLogin(location.search)} replace />;
  if (state.status === "not-staff") return <NoAccessScreen />;
  if (state.status === "loading") return <LoadingScreen />;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setError(null);
    try {
      const { response } = await api.POST("/api/auth/login/", {
        body: { email: String(form.get("email")), password: String(form.get("password")) },
      });
      if (response.ok) {
        // The cookies are set; now ask who this is. A staff member is sent on by the
        // Navigate above, a customer sees the no-access screen.
        await reload();
      } else {
        setError(loginErrorMessage(response.status));
      }
    } catch {
      setError("Server trenutno ne odgovara. Proverite vezu i pokušajte ponovo.");
    } finally {
      setSending(false);
    }
  }

  return (
    <CenteredScreen title="Prijava">
      <form onSubmit={onSubmit} className={styles.form}>
        <label className="field">
          Email
          <input name="email" type="email" autoComplete="username" required className="input" />
        </label>
        <label className="field">
          Lozinka
          <input name="password" type="password" autoComplete="current-password" required className="input" />
        </label>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <button type="submit" disabled={sending} className="button button-primary">
          {sending ? "Prijavljivanje…" : "Prijavi se"}
        </button>
      </form>
    </CenteredScreen>
  );
}
