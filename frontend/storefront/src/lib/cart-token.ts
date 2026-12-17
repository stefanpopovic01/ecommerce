/**
 * A guest's cart is found by a random token that the API gives with the first "add".
 * We keep it in localStorage and send it back as the X-Cart-Token header, on cart and
 * checkout requests. Why localStorage and not a cookie: see "The cart lives in the
 * browser" in docs/decisions.md. Browser only: localStorage doesn't exist on the server.
 */
import type { components } from "@/lib/api/schema";

const TOKEN_KEY = "cart-token";

export function hasCartToken() {
  return localStorage.getItem(TOKEN_KEY) !== null;
}

/** Keep the token the API sent, or forget ours when it sent none (the cart is gone). */
export function rememberToken(cart: components["schemas"]["Cart"]) {
  if (cart.token) {
    localStorage.setItem(TOKEN_KEY, cart.token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function cartHeaders() {
  const token = localStorage.getItem(TOKEN_KEY);
  return token ? { "X-Cart-Token": token } : {};
}
