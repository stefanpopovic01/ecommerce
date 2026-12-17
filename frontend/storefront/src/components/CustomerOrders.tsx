"use client";

import Link from "next/link";

import styles from "@/app/nalog/account.module.css";
import { ACCOUNT_HREF } from "@/lib/account";
import { ALL_PRODUCTS_HREF } from "@/lib/catalog";

import { AccountSkeleton } from "./AccountSkeleton";
import { OrderRows } from "./OrderRows";
import { useCustomerOrders } from "./useCustomerOrders";
import { useRequireLogin } from "./useRequireLogin";

/** Every order of the logged-in customer, newest first, older ones on request. */
export function CustomerOrders() {
  const user = useRequireLogin();
  const { orders, failed, hasMore, loadingMore, loadMore } = useCustomerOrders(user !== null);

  if (!user) return <AccountSkeleton />;

  return (
    <>
      <Link href={ACCOUNT_HREF} className={styles.back}>
        Nalog
      </Link>
      <h1 className={styles.title}>Porudžbine</h1>
      <div className={styles.columns}>
        <section>
          {failed ? (
            <p className={styles.error}>Porudžbine trenutno ne možemo da prikažemo. Osvežite stranicu.</p>
          ) : orders === null ? (
            <span className={`skeleton ${styles.skeletonBlock}`} aria-hidden="true" />
          ) : orders.length === 0 ? (
            <div className={styles.empty}>
              <p className={styles.muted}>Još nemate porudžbina.</p>
              <Link href={ALL_PRODUCTS_HREF} className={styles.button}>
                Pogledaj proizvode
              </Link>
            </div>
          ) : (
            <>
              <OrderRows orders={orders} />
              {hasMore && (
                <button type="button" className={`${styles.button} ${styles.more}`} aria-disabled={loadingMore} onClick={loadMore}>
                  {loadingMore ? "Učitavam…" : "Prikaži starije porudžbine"}
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
