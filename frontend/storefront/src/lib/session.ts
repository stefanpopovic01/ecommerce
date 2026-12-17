/**
 * Whether this browser has logged in, as a hint only. The login itself is in httpOnly
 * cookies that JavaScript can't see, so without this every visitor would have to ask the
 * API "who am I?" on every visit; most visitors are guests, and the answer would be a
 * 401 for each of them. The hint holds no secret and opens nothing: if it's out of date
 * (the login expired), that costs one 401, and the hint is cleared.
 */
const HINT_KEY = "logged-in";

export function hasLoginHint() {
  return localStorage.getItem(HINT_KEY) === "1";
}

export function setLoginHint(loggedIn: boolean) {
  if (loggedIn) {
    localStorage.setItem(HINT_KEY, "1");
  } else {
    localStorage.removeItem(HINT_KEY);
  }
}

/**
 * Sent on window when a request finds the login gone (refresh failed too). The account
 * and the cart both listen: the account forgets the user, the cart loads as a guest's.
 */
export const LOGGED_OUT_EVENT = "shop:logged-out";
