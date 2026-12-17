"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import styles from "@/app/nalog/account.module.css";
import { shop } from "@/config/shop";
import { browserApi } from "@/lib/api/browser";
import type { CustomerOrder } from "@/lib/orders";

import { AccountSkeleton } from "./AccountSkeleton";
import { OrderDetails, OrderMessage, OrderSkeleton } from "./OrderDetails";
import { useRequireLogin } from "./useRequireLogin";

type State = { kind: "loading" } | { kind: "missing" } | { kind: "failed" } | { kind: "found"; order: CustomerOrder };

/**
 * One of the logged-in customer's orders, by its number: the page their order emails link
 * to. The API only looks among this customer's orders, so someone else's number is simply
 * "not found".
 */
export function CustomerOrderView({ orderNumber }: { orderNumber: string }) {
  const user = useRequireLogin();
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    browserApi
      .GET("/api/orders/{order_number}/", { params: { path: { order_number: orderNumber } } })
      .then(({ data, response }) => {
        if (cancelled) return;
        if (data) setState({ kind: "found", order: data });
        else setState({ kind: response.status === 404 ? "missing" : "failed" });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [user, orderNumber]);

  if (!user) return <AccountSkeleton />;

  return (
    <>
      <Link href="/nalog/porudzbine" className={styles.back}>
        Sve porudžbine
      </Link>
      {state.kind === "loading" && <OrderSkeleton />}
      {state.kind === "found" && <OrderDetails order={state.order} />}
      {state.kind === "missing" && (
        <OrderMessage title="Porudžbina nije pronađena">
          Na ovom nalogu nema porudžbine sa brojem {orderNumber}. Ako ste je poručili bez prijave, otvorite je iz
          mejla sa potvrdom ili nam pišite na <a href={`mailto:${shop.contact.email}`}>{shop.contact.email}</a>.
        </OrderMessage>
      )}
      {state.kind === "failed" && (
        <OrderMessage title="Porudžbinu trenutno ne možemo da prikažemo">Osvežite stranicu za koji trenutak.</OrderMessage>
      )}
    </>
  );
}
