/**
 * Account pages' addresses, where to go after login, and the API's account refusals in
 * Serbian (its messages are English, for developers).
 */
import type { FieldErrors } from "@/lib/checkout";

export const LOGIN_HREF = "/nalog/prijava";
export const REGISTER_HREF = "/nalog/registracija";
export const ACCOUNT_HREF = "/nalog";
export const FORGOT_PASSWORD_HREF = "/nalog/zaboravljena-lozinka";

/** What an account email's link carries after #: who (uid) and the one-time key (token). */
export type LinkToken = { uid: string; token: string };

/**
 * Reads uid and token from the address's # part (see VERIFY_EMAIL_PATH and the others in
 * the backend's accounts/services.py), then takes them out of the address bar: they open
 * the account, so they shouldn't stay in the browser's history or in a shared screenshot.
 * Call once per page; the second call finds nothing.
 */
export function takeLinkToken(): LinkToken | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const uid = params.get("uid");
  const token = params.get("token");
  if (!uid || !token) return null;
  window.history.replaceState(null, "", window.location.pathname);
  return { uid, token };
}

/** The login page, remembering the page to come back to. */
export function loginHref(back?: string) {
  return back ? `${LOGIN_HREF}?posle=${encodeURIComponent(back)}` : LOGIN_HREF;
}

/**
 * Where to go after logging in: the ?posle= page, if it's one of ours, else the account
 * (someone who came to log in without a page to return to most likely wants that). Anyone can send a
 * link to our login page with any ?posle=, so an outside address there (https://other.site,
 * or //other.site, which the browser also reads as another site) would let a phishing
 * page borrow our login: log in for real, land on their copy. Only a path on this site
 * passes. "/\\" is refused too, since some browsers read a backslash like a slash.
 */
export function nextPath(): string {
  const value = new URLSearchParams(window.location.search).get("posle");
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return ACCOUNT_HREF;
  }
  return value;
}

export function loginErrorMessage(status: number) {
  if (status === 401) {
    // The same answer for a wrong password and an unknown email: the API doesn't say which.
    return "Pogrešan email ili lozinka.";
  }
  if (status === 429) {
    return "Previše pokušaja prijave. Sačekajte malo pa pokušajte ponovo.";
  }
  return "Prijava trenutno nije uspela. Proverite vezu sa internetom i pokušajte ponovo.";
}

/**
 * Registration's field errors. DRF sends them without codes, as English sentences per
 * field, so the email's two cases are told apart by the backend's own wording
 * (validate_email in accounts/serializers.py). Any password refusal gets one message:
 * Django's four checks (length, common, only digits, too like the name) are all
 * answered by "choose a longer, less predictable one".
 */
export function registerFieldErrors(body: unknown): FieldErrors {
  const errors: FieldErrors = {};
  if (!body || typeof body !== "object") return errors;
  for (const [field, messages] of Object.entries(body)) {
    const text = Array.isArray(messages) ? messages.join(" ") : String(messages);
    switch (field) {
      case "email":
        errors.email = text.includes("already exists")
          ? "Nalog sa ovom email adresom već postoji. Prijavite se."
          : "Unesite ispravnu email adresu, npr. ime@primer.rs.";
        break;
      case "password":
        errors.password = "Lozinka je preslaba. Izaberite dužu i manje predvidivu, koja ne liči na Vaše ime ili email.";
        break;
      default:
        errors[field] = "Proverite ovo polje.";
    }
  }
  return errors;
}
