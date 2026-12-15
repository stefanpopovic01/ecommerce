/**
 * The API client for public data, used by server components (product lists, product
 * pages, categories): the Next.js server asks Django directly, so CORS doesn't apply
 * (it's a browser rule) and no cookies are sent. Logged-in requests (cart, checkout,
 * account) come from the browser through a separate client, added with the cart.
 *
 * Typed from the backend's OpenAPI schema: `npm run api:types` after an API change.
 */
import createClient from "openapi-fetch";

import type { paths } from "./schema";

const baseUrl = process.env.NEXT_PUBLIC_API_URL;
if (!baseUrl) {
  throw new Error("NEXT_PUBLIC_API_URL is not set. Copy .env.example to .env.local.");
}

export const api = createClient<paths>({ baseUrl });
