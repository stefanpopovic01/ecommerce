"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { browserApi } from "@/lib/api/browser";
import type { components } from "@/lib/api/schema";
import { type CartRefusal, cartErrorMessage } from "@/lib/cart-errors";
import { cartHeaders, hasCartToken, rememberToken } from "@/lib/cart-token";
import { hasLoginHint, LOGGED_OUT_EVENT } from "@/lib/session";
import { listenToOtherTabs, tellOtherTabs } from "@/lib/tabs";

export type Cart = components["schemas"]["Cart"];

type CartState = {
  cart: Cart | null; // null until loaded, and for a visitor who has no cart yet
  ready: boolean; // false until we know: the header waits, so it never shows a wrong 0
};

// The changes below return null when they worked, else what to tell the customer.
type CartContextValue = CartState & {
  add: (variantId: string) => Promise<string | null>;
  setQuantity: (itemId: string, quantity: number) => Promise<string | null>;
  remove: (itemId: string) => Promise<string | null>;
  /** Load the cart again, after something elsewhere (checkout) found it had changed. */
  refresh: () => void;
  /** Right after login: move the guest cart into the account's. */
  mergeAfterLogin: () => Promise<void>;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

/**
 * The cart from the API: a guest's by its token, a logged-in customer's by the login
 * cookie. null when there's neither. Throws when the API can't be reached.
 */
async function fetchCart() {
  if (!hasCartToken() && !hasLoginHint()) return null;
  const { data } = await browserApi.GET("/api/cart/", { params: { header: cartHeaders() } });
  if (!data) throw new Error("The cart could not be loaded.");
  rememberToken(data); // an old token (cart ordered or cleaned up) comes back as null
  return data;
}

// What every openapi-fetch call returns, as far as a cart change needs it.
type Answer = { data?: Cart; error?: unknown; response: Response };

/**
 * Holds the visitor's cart for every page. It sits in the root layout, which stays
 * mounted while the visitor moves between pages, so the cart is loaded once per visit,
 * not once per page. A visitor who never added anything has no token, and costs no request.
 */
export function CartProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CartState>({ cart: null, ready: false });
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    let cancelled = false; // the page went away before the answer came
    fetchCart()
      .then((cart) => {
        if (!cancelled) setState({ cart, ready: true });
      })
      .catch(() => {
        // The API down: no count rather than an error. The token stays for the next visit.
        if (!cancelled) setState({ cart: null, ready: true });
      });

    // The login is gone: the cart shown was the account's. Load whatever this browser has
    // as a guest now (nothing, after a merge at login).
    const reload = () => {
      fetchCart()
        .then((cart) => setState({ cart, ready: true }))
        .catch(() => setState({ cart: null, ready: true }));
    };
    window.addEventListener(LOGGED_OUT_EVENT, reload);
    return () => {
      cancelled = true;
      window.removeEventListener(LOGGED_OUT_EVENT, reload);
    };
  }, []);

  // useCallback: the same function on every render, so checkout can list it in an
  // effect's dependencies without that effect running again each time the cart re-renders.
  const refresh = useCallback(() => {
    fetchCart()
      .then((cart) => setState({ cart, ready: true }))
      .catch(() => {}); // can't reach the API: keep showing what we have
  }, []);

  /**
   * The guest cart goes into the account's cart (quantities add up, capped at stock;
   * docs/decisions.md, "Merging after login is an explicit call"). The answer is the
   * account's cart, without a token, so the guest token is forgotten. Without a guest
   * token there's nothing to merge: just load the account's cart.
   */
  async function mergeAfterLogin() {
    if (!hasCartToken()) {
      refresh();
      return;
    }
    try {
      const { data } = await browserApi.POST("/api/cart/merge/", { params: { header: cartHeaders() } });
      if (data) {
        rememberToken(data);
        setState({ cart: data, ready: true });
        tellOtherTabs("cart-changed");
      }
    } catch {
      refresh(); // the merge can be asked again at the next login; show what the API has
    }
  }

  // Another tab changed the cart, or logged in or out: load it again, so this tab doesn't
  // show (or order) an old cart. Checkout's totals follow by themselves (they watch the cart).
  useEffect(() => listenToOtherTabs(() => refresh()), [refresh]);

  /** Send one change. Every cart endpoint answers with the whole cart, which replaces ours. */
  async function change(send: () => Promise<Answer>) {
    try {
      const { data, error, response } = await send();
      if (data) {
        rememberToken(data); // the first add creates the cart and brings its token
        setState({ cart: data, ready: true });
        tellOtherTabs("cart-changed");
        return null;
      }
      // The schema doesn't describe the refusal's body, so we say what it is.
      const refusal = error as CartRefusal | undefined;
      // The cart changed somewhere else (ordered, or a line removed, in another tab):
      // load it again, so the customer sees what's really in it.
      if (refusal?.code === "cart_not_active" || response.status === 404) {
        refresh();
      }
      return cartErrorMessage(refusal);
    } catch {
      return cartErrorMessage(undefined); // the request never reached the API
    }
  }

  const add = (variantId: string) =>
    change(() =>
      browserApi.POST("/api/cart/items/", {
        params: { header: cartHeaders() },
        body: { variant: variantId, quantity: 1 },
      }),
    );

  const setQuantity = (itemId: string, quantity: number) =>
    change(() =>
      browserApi.PATCH("/api/cart/items/{item_id}/", {
        params: { header: cartHeaders(), path: { item_id: itemId } },
        body: { quantity },
      }),
    );

  const remove = (itemId: string) =>
    change(() =>
      browserApi.DELETE("/api/cart/items/{item_id}/", {
        params: { header: cartHeaders(), path: { item_id: itemId } },
      }),
    );

  return (
    <CartContext
      value={{
        ...state,
        add,
        setQuantity,
        remove,
        refresh,
        mergeAfterLogin,
        drawerOpen,
        openDrawer: () => setDrawerOpen(true),
        closeDrawer: () => setDrawerOpen(false),
      }}
    >
      {children}
    </CartContext>
  );
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) {
    throw new Error("useCart() needs a <CartProvider> above it (it's in the root layout).");
  }
  return value;
}
