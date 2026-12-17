"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { nextPath } from "@/lib/account";
import { setLoginHint } from "@/lib/session";

import { type User, useAccount } from "./AccountProvider";
import { useCart } from "./CartProvider";

/**
 * What the login and the registration page do once the API has logged the customer in:
 * remember them, merge the guest cart into the account (before leaving, so the header
 * already shows the merged cart), and go back to the page they came from. replace, not
 * push: Back shouldn't return to a login form they no longer need.
 *
 * Also sends someone who opens these pages while already logged in straight on.
 */
export function useCompleteLogin() {
  const { user, ready, loggedIn } = useAccount();
  const { mergeAfterLogin } = useCart();
  const router = useRouter();

  useEffect(() => {
    if (ready && user) router.replace(nextPath());
  }, [ready, user, router]);

  return async function completeLogin(newUser: User) {
    setLoginHint(true); // first: loading the account's cart only happens with the hint set
    await mergeAfterLogin();
    loggedIn(newUser); // last: this is what makes the effect above leave the page
  };
}
