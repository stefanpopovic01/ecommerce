"use client";

import { useEffect, useState } from "react";

import { shop } from "@/config/shop";
import { browserApi } from "@/lib/api/browser";
import type { GuestOrder } from "@/lib/orders";

import { OrderDetails, OrderMessage, OrderSkeleton } from "./OrderDetails";

type State = { kind: "loading" } | { kind: "missing" } | { kind: "failed" } | { kind: "found"; order: GuestOrder };

/** The order for a token, or why there isn't one to show. */
async function loadOrder(token: string): Promise<State> {
  if (!token) return { kind: "missing" };
  try {
    const { data, response } = await browserApi.GET("/api/orders/guest/", {
      params: { header: { "X-Order-Token": token } },
    });
    if (data) return { kind: "found", order: data };
    return { kind: response.status === 404 ? "missing" : "failed" };
  } catch {
    return { kind: "failed" }; // the API couldn't be reached
  }
}

/**
 * A guest's order, opened with the signed token after # in the address. The token goes
 * to the API in the X-Order-Token header (never in a URL), and the API answers with the
 * order without the phone and with the email masked, because these links get forwarded.
 */
export function OrderView() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let latest = 0; // which load is the newest: an older answer arriving late is ignored

    function load() {
      const round = ++latest;
      loadOrder(window.location.hash.slice(1)).then((next) => {
        if (round === latest) setState(next);
      });
    }

    load();
    // Opening another order's link in this tab changes only the part after #, and the
    // browser doesn't reload the page for that: load the order it names now.
    window.addEventListener("hashchange", load);
    return () => {
      latest = -1; // the page went away: ignore whatever is still on its way
      window.removeEventListener("hashchange", load);
    };
  }, []);

  switch (state.kind) {
    case "loading":
      return <OrderSkeleton />;
    case "missing":
      return (
        <OrderMessage title="Porudžbina nije pronađena">
          Link je možda nepotpun. Otvorite ga ponovo iz mejla sa potvrdom porudžbine ili nam pišite na{" "}
          <a href={`mailto:${shop.contact.email}`}>{shop.contact.email}</a>.
        </OrderMessage>
      );
    case "failed":
      return (
        <OrderMessage title="Porudžbinu trenutno ne možemo da prikažemo">
          Osvežite stranicu za koji trenutak.
        </OrderMessage>
      );
    case "found":
      return <OrderDetails order={state.order} />;
  }
}
