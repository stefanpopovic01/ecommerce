// The panel's addresses, in one place so links and redirects can't drift apart.
export const HOME_PATH = "/";
export const LOGIN_PATH = "/prijava";

/** The login page, with the page to come back to after logging in (if there is one). */
export function loginHref(returnTo: string) {
  if (returnTo === HOME_PATH) return LOGIN_PATH;
  return `${LOGIN_PATH}?posle=${encodeURIComponent(returnTo)}`;
}

/**
 * Where to go after logging in: the ?posle= page, if it's one of ours, else home.
 * Anyone can send a staff member a link to our login page with any ?posle=, so an
 * outside address there (https://other.site, or //other.site, which the browser also
 * reads as another site) would let a phishing page borrow our login: log in for real,
 * land on their copy. Only a path on this site passes. "/\" is refused too, since some
 * browsers read a backslash like a slash. The same rule as the storefront's nextPath.
 */
export function pathAfterLogin(search: string) {
  const value = new URLSearchParams(search).get("posle");
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return HOME_PATH;
  }
  return value;
}
