"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ACCOUNT_HREF, LOGIN_HREF, loginHref } from "@/lib/account";

import { useAccount } from "./AccountProvider";

/**
 * "Nalog" in the header and the mobile menu: the account for a logged-in customer, the
 * login page for a guest, remembering this page to come back to. Only the path is kept:
 * never the part after # (the order page's token would otherwise travel in ?posle=, an
 * address that ends up in server logs).
 */
export function AccountLink({ className }: { className?: string }) {
  const { user } = useAccount();
  const pathname = usePathname();

  let href = ACCOUNT_HREF;
  if (!user) {
    // No ?posle= from the home page or the account pages: without it, login leads to the account.
    href = pathname === "/" || pathname.startsWith("/nalog") ? LOGIN_HREF : loginHref(pathname);
  }

  return (
    <Link href={href} className={className}>
      Nalog
    </Link>
  );
}
