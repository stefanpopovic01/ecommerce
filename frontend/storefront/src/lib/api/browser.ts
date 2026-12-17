/**
 * The API client for the browser: the cart, checkout and the account. These requests
 * can't go through the Next server: they belong to one visitor (their cart token, their
 * login cookies). The browser calls Django directly, so CORS applies (CORS_ALLOWED_ORIGINS,
 * CORS_ALLOW_HEADERS and CORS_ALLOW_CREDENTIALS in settings.py).
 *
 * Every request goes through shopFetch below, which does the three things a logged-in
 * request needs, so no page has to think about them:
 *   1. credentials: "include": the shop and the API are different origins (www. and api.),
 *      and the browser sends the login cookies to another origin only when asked to.
 *   2. X-CSRFToken on POST, PATCH and DELETE: with the login in a cookie, the browser would
 *      attach it to a request another site's page starts too. The token proves the request
 *      came from our page (docs/decisions.md, "Cookie login comes with CSRF protection").
 *   3. A silent refresh: the access token lives 10 minutes. On a 401 we refresh once and
 *      send the request again, and the customer notices nothing.
 */
import createClient from "openapi-fetch";

import { LOGGED_OUT_EVENT, setLoginHint } from "@/lib/session";

import type { paths } from "./schema";

const baseUrl = process.env.NEXT_PUBLIC_API_URL;

// --- CSRF ---------------------------------------------------------------------------

// Fetched once, when the first POST/PATCH/DELETE needs it, and kept in memory. Django
// sets the matching csrftoken cookie (on the API's host) with the same answer.
let csrfToken: Promise<string> | null = null;

function getCsrfToken() {
  csrfToken ??= fetch(`${baseUrl}/api/auth/csrf/`, { credentials: "include" })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error("No CSRF token."))))
    .then((body: { csrf_token: string }) => body.csrf_token)
    .catch((error) => {
      csrfToken = null; // try again next time instead of keeping a failure
      throw error;
    });
  return csrfToken;
}

const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

async function send(request: Request) {
  if (!SAFE_METHODS.includes(request.method)) {
    request.headers.set("X-CSRFToken", await getCsrfToken());
  }
  return fetch(request);
}

/** Django answers a failed CSRF check with 403 and a detail starting "CSRF Failed". */
async function isCsrfFailure(response: Response) {
  if (response.status !== 403) return false;
  const body = await response.clone().json().catch(() => null);
  return typeof body?.detail === "string" && body.detail.startsWith("CSRF Failed");
}

// --- Refresh ------------------------------------------------------------------------

// These answer 401 for a wrong password or a dead refresh token: that isn't an expired
// login, so refreshing and trying again would only make a wrong answer slower.
const NO_REFRESH = ["/api/auth/login/", "/api/auth/register/", "/api/auth/google/", "/api/auth/token/"];

// One refresh at a time. Requests that get a 401 together all wait for the same one;
// separate refreshes would each send the same refresh token, and rotation lets only one win.
let refreshing: Promise<void> | null = null;

function refreshLogin() {
  refreshing ??= send(new Request(`${baseUrl}/api/auth/token/refresh/`, { method: "POST", credentials: "include" }))
    .then(() => undefined) // success or not, the request is tried again (see shopFetch)
    .catch(() => undefined)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function shopFetch(request: Request): Promise<Response> {
  // A request's body can be read once: keep a copy in case it has to go again.
  const again = request.clone();
  const response = await send(request);

  if (await isCsrfFailure(response)) {
    csrfToken = null; // our token is stale (the cookie expired or was cleared): get a new pair
    return send(again);
  }

  const path = new URL(request.url).pathname;
  if (response.status !== 401 || NO_REFRESH.some((prefix) => path.startsWith(prefix))) {
    return response;
  }

  // Tried again even if the refresh itself failed: usually that means another tab
  // refreshed a moment earlier, and the browser already holds its new cookies
  // (docs/decisions.md, "A failed refresh does not clear the cookies").
  await refreshLogin();
  const retried = await send(again);
  if (retried.status === 401) {
    await forgetLogin();
  }
  return retried;
}

/**
 * Still refused after a refresh: the login really is gone (the password was changed on
 * another device, or 14 days passed). Logout clears both cookies whatever state they're
 * in; without that, a revoked access cookie would keep turning even guest requests (the
 * cart) into 401s until it expired. Then the account and the cart are told.
 */
let forgetting: Promise<void> | null = null; // shared, like the refresh: one logout, however many requests found out

function forgetLogin() {
  forgetting ??= (async () => {
    setLoginHint(false);
    await send(new Request(`${baseUrl}/api/auth/token/logout/`, { method: "POST", credentials: "include" })).catch(
      () => undefined,
    );
    window.dispatchEvent(new Event(LOGGED_OUT_EVENT));
  })().finally(() => {
    forgetting = null;
  });
  return forgetting;
}

export const browserApi = createClient<paths>({ baseUrl, credentials: "include", fetch: shopFetch });
