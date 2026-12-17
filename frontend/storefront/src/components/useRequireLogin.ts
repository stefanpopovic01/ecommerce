"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { loginHref } from "@/lib/account";

import { useAccount } from "./AccountProvider";

/**
 * For pages that only make sense logged in (the account, the customer's orders). A guest
 * goes to the login page, which brings them back here afterwards. Returns the user, or
 * null while we don't know yet or while leaving: the page shows its skeleton then.
 *
 * The API is what protects the data: it answers 401 to anyone not logged in. This only
 * spares a guest an empty page.
 *
 * active=false while the customer is logging out on purpose: the page sends them home
 * itself, and this mustn't send them to the login page at the same moment.
 */
export function useRequireLogin(active = true) {
  const { user, ready } = useAccount();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (active && ready && !user) router.replace(loginHref(pathname));
  }, [active, ready, user, router, pathname]);

  return user;
}
