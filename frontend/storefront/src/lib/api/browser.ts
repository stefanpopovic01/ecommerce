/**
 * The API client for the browser: the cart now, checkout and the account later. These
 * requests can't go through the Next server, because they belong to one visitor (their
 * cart token now, their login cookie once there's a login).
 *
 * The browser calls Django directly, so CORS applies: Django allows our origin and the
 * X-Cart-Token header (CORS_ALLOWED_ORIGINS and CORS_ALLOW_HEADERS in settings.py).
 * Login cookies (`credentials: "include"`) and the CSRF header come with the account step.
 */
import createClient from "openapi-fetch";

import type { paths } from "./schema";

export const browserApi = createClient<paths>({ baseUrl: process.env.NEXT_PUBLIC_API_URL });
