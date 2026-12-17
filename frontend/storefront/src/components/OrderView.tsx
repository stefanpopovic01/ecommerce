"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { shop } from "@/config/shop";
import { browserApi } from "@/lib/api/browser";
import { readAttributes } from "@/lib/catalog";
import { formatDate, formatPrice } from "@/lib/format";
import {
  type GuestOrder,
  type OrderAddress,
  orderHeadline,
  orderSteps,
  paymentText,
  readAddress,
} from "@/lib/orders";

import styles from "./OrderView.module.css";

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
        <Message title="Porudžbina nije pronađena">
          Link je možda nepotpun. Otvorite ga ponovo iz mejla sa potvrdom porudžbine ili nam pišite na{" "}
          <a href={`mailto:${shop.contact.email}`}>{shop.contact.email}</a>.
        </Message>
      );
    case "failed":
      return (
        <Message title="Porudžbinu trenutno ne možemo da prikažemo">
          Osvežite stranicu za koji trenutak.
        </Message>
      );
    case "found":
      return <Order order={state.order} />;
  }
}

function Order({ order }: { order: GuestOrder }) {
  const status = order.status ?? "pending";
  const shipping = readAddress(order.shipping_address);
  const billing = readAddress(order.billing_address);
  const pickup = shipping === null;
  // Usually billing is a copy of the delivery address: don't show the same lines twice.
  const separateBilling = billing !== null && !sameAddress(billing, shipping);
  const { title, text } = orderHeadline(status, pickup);
  const heading = useRef<HTMLHeadingElement>(null);

  // Right after ordering the customer arrives here from the button: focus moves to the
  // heading, so a screen reader starts with "Hvala, porudžbina je primljena".
  useEffect(() => heading.current?.focus(), []);

  return (
    <article className={styles.order}>
      <header className={styles.head}>
        <h1 ref={heading} tabIndex={-1} className={styles.title}>
          {title}
        </h1>
        <p className={styles.lead}>{text}</p>
        <p className={styles.muted}>
          Broj porudžbine <strong className={styles.number}>{order.order_number}</strong>, poručeno{" "}
          {formatDate(order.created_at)}
        </p>
      </header>

      <Progress status={status} pickup={pickup} />

      <div className={styles.columns}>
        <section aria-labelledby="items-heading">
          <h2 id="items-heading" className={styles.heading}>
            Proizvodi
          </h2>
          <ul className={styles.lines}>
            {order.items.map((item) => {
              const options = readAttributes(item.variant_attributes)
                .map(([, value]) => value)
                .join(", ");
              return (
                <li key={item.id} className={styles.line}>
                  <div className={styles.photo}>
                    {item.image && <Image src={item.image} alt="" fill sizes="4rem" />}
                  </div>
                  <div>
                    <p>{item.product_name}</p>
                    <p className={styles.muted}>
                      {options && `${options}, `}
                      {item.quantity} × {formatPrice(item.unit_price)}
                    </p>
                  </div>
                  <p>{formatPrice(item.line_total)}</p>
                </li>
              );
            })}
          </ul>

          <dl className={styles.totals}>
            <div>
              <dt>Međuzbir</dt>
              <dd>{formatPrice(order.subtotal)}</dd>
            </div>
            {order.discount_total && Number(order.discount_total) > 0 && (
              <div>
                <dt>Popust{order.discount_code && ` (${order.discount_code})`}</dt>
                <dd>−{formatPrice(order.discount_total)}</dd>
              </div>
            )}
            <div>
              <dt>Dostava</dt>
              <dd>{Number(order.shipping_total ?? 0) === 0 ? "Besplatno" : formatPrice(order.shipping_total ?? "0")}</dd>
            </div>
            <div className={styles.grandTotal}>
              <dt>Ukupno</dt>
              <dd>{formatPrice(order.grand_total)}</dd>
            </div>
          </dl>
          <p className={styles.muted}>
            Sa uračunatim PDV-om ({Number(order.tax_rate)}%): {formatPrice(order.tax_total)}
          </p>
        </section>

        <aside className={styles.details}>
          <section>
            <h2 className={styles.heading}>Isporuka</h2>
            <p>{order.shipping_method_name}</p>
            {shipping && <Address address={shipping} />}
          </section>
          <section>
            <h2 className={styles.heading}>Plaćanje</h2>
            <p>{paymentText(order.payment_status)}</p>
          </section>
          {billing && separateBilling && (
            <section>
              <h2 className={styles.heading}>Podaci za račun</h2>
              <Address address={billing} />
            </section>
          )}
          {order.customer_note && (
            <section>
              <h2 className={styles.heading}>Napomena</h2>
              <p>{order.customer_note}</p>
            </section>
          )}
          <p className={styles.muted}>
            Potvrdu smo poslali na {order.email}. Pitanja o porudžbini? Pišite nam na{" "}
            <a href={`mailto:${shop.contact.email}`}>{shop.contact.email}</a>.
          </p>
        </aside>
      </div>
    </article>
  );
}

/**
 * Where the order is, as steps: the stages really are a sequence, so they're an ordered
 * list, with aria-current on the one it's at. A cancelled or returned order left the
 * sequence, so it gets no steps, only its heading.
 */
function Progress({ status, pickup }: { status: string; pickup: boolean }) {
  const steps = orderSteps(pickup);
  const current = steps.findIndex((step) => step.status === status);
  if (current === -1) return null;

  return (
    // --done: the reached steps' share of the track, each step being one equal column.
    <ol className={styles.steps} style={{ "--done": (current + 1) / steps.length } as React.CSSProperties}>
      {steps.map((step, index) => (
        <li
          key={step.status}
          className={index <= current ? styles.reached : undefined}
          aria-current={index === current ? "step" : undefined}
        >
          {step.label}
        </li>
      ))}
    </ol>
  );
}

function sameAddress(a: OrderAddress, b: OrderAddress | null) {
  const fields = ["full_name", "line1", "line2", "postal_code", "city"] as const;
  return b !== null && fields.every((field) => (a[field] ?? "") === (b[field] ?? ""));
}

function Address({ address }: { address: OrderAddress }) {
  return (
    <address className={styles.address}>
      {address.full_name}
      <br />
      {address.line1}
      {address.line2 && `, ${address.line2}`}
      <br />
      {address.postal_code} {address.city}
    </address>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={styles.head}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.lead}>{children}</p>
    </div>
  );
}

function OrderSkeleton() {
  return (
    <div className={styles.order} aria-busy="true">
      <span className="visually-hidden">Učitavanje porudžbine…</span>
      <div className={styles.head}>
        <span className={`skeleton ${styles.titleSkeleton}`} />
        <span className={`skeleton ${styles.lineSkeleton}`} />
      </div>
      <span className={`skeleton ${styles.blockSkeleton}`} />
    </div>
  );
}
