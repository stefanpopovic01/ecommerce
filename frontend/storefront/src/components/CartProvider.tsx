"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { browserApi } from "@/lib/api/browser";
import type { components } from "@/lib/api/schema";
import { type CartRefusal, cartErrorMessage } from "@/lib/cart-errors";

export type Cart = components["schemas"]["Cart"];

type CartState = {
  cart: Cart | null; // null until loaded, and for a visitor who has no cart yet
  ready: boolean; // false until we know: the header waits, so it never shows a wrong 0
};

type CartContextValue = CartState & {
  /** Add one unit of a variant. Returns null when it worked, else what to tell the customer. */
  add: (variantId: string) => Promise<string | null>;
};

const CartContext = createContext<CartContextValue | null>(null);

// A guest's cart is found by a random token that the API gives with the first "add".
// We keep it in localStorage and send it back as the X-Cart-Token header.
// Why localStorage and not a cookie: see "The cart lives in the browser" in docs/decisions.md.
const TOKEN_KEY = "cart-token";

/** Keep the token the API sent, or forget ours when it sent none (the cart is gone). */
function rememberToken(cart: Cart) {
  if (cart.token) {
    localStorage.setItem(TOKEN_KEY, cart.token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

function cartHeaders() {
  const token = localStorage.getItem(TOKEN_KEY);
  return token ? { "X-Cart-Token": token } : {};
}

/**
 * Holds the visitor's cart for every page. It sits in the root layout, which stays
 * mounted while the visitor moves between pages, so the cart is loaded once per visit,
 * not once per page. A visitor who never added anything has no token, and costs no request.
 */
export function CartProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CartState>({ cart: null, ready: false });

  useEffect(() => {
    let cancelled = false; // the page went away before the answer came

    async function load() {
      if (!localStorage.getItem(TOKEN_KEY)) {
        setState({ cart: null, ready: true });
        return;
      }
      const { data } = await browserApi.GET("/api/cart/", { params: { header: cartHeaders() } });
      if (cancelled) return;
      if (data) {
        rememberToken(data); // an old token (cart ordered or cleaned up) comes back as null
      }
      // The API down: no count rather than an error. The token stays for the next visit.
      setState({ cart: data ?? null, ready: true });
    }

    load().catch(() => {
      if (!cancelled) setState({ cart: null, ready: true });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function add(variantId: string) {
    try {
      const { data, error } = await browserApi.POST("/api/cart/items/", {
        params: { header: cartHeaders() },
        body: { variant: variantId, quantity: 1 },
      });
      if (data) {
        // The first add creates the cart: its token comes back here and is kept.
        rememberToken(data);
        setState({ cart: data, ready: true });
        return null;
      }
      // The schema doesn't describe the refusal's body, so we say what it is.
      return cartErrorMessage(error as CartRefusal | undefined);
    } catch {
      return cartErrorMessage(undefined); // the request never reached the API
    }
  }

  return <CartContext value={{ ...state, add }}>{children}</CartContext>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) {
    throw new Error("useCart() needs a <CartProvider> above it (it's in the root layout).");
  }
  return value;
}
