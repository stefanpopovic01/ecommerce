"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { browserApi } from "@/lib/api/browser";
import type { components } from "@/lib/api/schema";
import { hasLoginHint, LOGGED_OUT_EVENT, setLoginHint } from "@/lib/session";
import { listenToOtherTabs, tellOtherTabs } from "@/lib/tabs";

export type User = components["schemas"]["User"];

type AccountState = {
  user: User | null; // null for a guest, and until we know
  ready: boolean; // false until we know, so nothing shows "log in" to someone logged in
};

type AccountContextValue = AccountState & {
  /** After login or registration: the cookies are set, remember who it is. */
  loggedIn: (user: User) => void;
  /** After the customer changed their details: the API's answer replaces ours. */
  updated: (user: User) => void;
  /** Ask the API again (the email was just verified on another page). */
  reload: () => void;
  logOut: () => Promise<void>;
};

const AccountContext = createContext<AccountContextValue | null>(null);

/** The logged-in customer, or null. Asks the API only when this browser has logged in. */
async function loadUser(): Promise<User | null> {
  if (!hasLoginHint()) return null;
  const { data } = await browserApi.GET("/api/auth/me/");
  if (!data) setLoginHint(false); // the login is gone (a 401 after refresh and one retry)
  return data ?? null;
}

/**
 * Who is logged in, for every page: the header, checkout, the account pages. In the root
 * layout like the cart, so it's asked once per visit, not per page.
 */
export function AccountProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AccountState>({ user: null, ready: false });

  useEffect(() => {
    let cancelled = false;
    loadUser()
      .then((user) => {
        if (!cancelled) setState({ user, ready: true });
      })
      .catch(() => {
        // The API can't be reached: treat as a guest for now, but keep the hint.
        if (!cancelled) setState({ user: null, ready: true });
      });

    // A request elsewhere found the login gone: forget the user.
    const forget = () => setState({ user: null, ready: true });
    window.addEventListener(LOGGED_OUT_EVENT, forget);
    return () => {
      cancelled = true;
      window.removeEventListener(LOGGED_OUT_EVENT, forget);
    };
  }, []);

  function loggedIn(user: User) {
    setLoginHint(true);
    setState({ user, ready: true });
    tellOtherTabs("account-changed");
  }

  function updated(user: User) {
    setState({ user, ready: true });
  }

  // Logged in or out in another tab: ask the API who this is now.
  useEffect(
    () =>
      listenToOtherTabs((message) => {
        if (message !== "account-changed") return;
        loadUser()
          .then((user) => setState({ user, ready: true }))
          .catch(() => {});
      }),
    [],
  );

  function reload() {
    loadUser()
      .then((user) => setState({ user, ready: true }))
      .catch(() => {}); // can't reach the API: keep what we have
  }

  /**
   * Logout always succeeds on the API's side (it clears both cookies whatever state they're
   * in), so the shop forgets the login even if the request fails. The event tells the
   * cart too: the account's cart stays with the account, and this browser starts empty.
   */
  async function logOut() {
    await browserApi.POST("/api/auth/token/logout/", {}).catch(() => undefined);
    setLoginHint(false);
    window.dispatchEvent(new Event(LOGGED_OUT_EVENT));
    tellOtherTabs("account-changed");
  }

  return <AccountContext value={{ ...state, loggedIn, updated, reload, logOut }}>{children}</AccountContext>;
}

export function useAccount() {
  const value = useContext(AccountContext);
  if (!value) {
    throw new Error("useAccount() needs an <AccountProvider> above it (it's in the root layout).");
  }
  return value;
}
