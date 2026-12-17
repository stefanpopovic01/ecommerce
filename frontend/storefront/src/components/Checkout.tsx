"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { browserApi } from "@/lib/api/browser";
import type { components } from "@/lib/api/schema";
import { cartHeaders } from "@/lib/cart-token";
import { ALL_PRODUCTS_HREF, readAttributes } from "@/lib/catalog";
import { formatPrice, formatWorkingDays } from "@/lib/format";

import { useCart } from "./CartProvider";
import styles from "./Checkout.module.css";

type ShippingMethod = components["schemas"]["ShippingMethod"];
type Totals = components["schemas"]["Totals"];

type Props = {
  methods: ShippingMethod[];
};

// Preview refusals, in Serbian. The API's `detail` is English, for developers.
function previewErrorMessage(code: string | undefined) {
  switch (code) {
    case "unavailable":
      return "Neki proizvodi više nisu u prodaji. Ukloni ih iz korpe pa nastavi.";
    case "shipping_method_unavailable":
      return "Ovaj način isporuke trenutno nije dostupan. Izaberi drugi.";
    default:
      return "Ukupan iznos trenutno ne možemo da izračunamo. Osveži stranicu ili pokušaj malo kasnije.";
  }
}

/**
 * The checkout form and the order summary beside it. The money always comes from the
 * API: preview returns what checkout would charge for this cart and shipping method,
 * and it's asked again whenever either changes. The browser never adds prices up.
 */
export function Checkout({ methods }: Props) {
  const { cart, ready, refresh, openDrawer } = useCart();
  const [methodId, setMethodId] = useState(methods[0]?.id);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Ask again when the cart's contents change (in the drawer, say) or the method does.
  // Not on every render: preview is throttled, so it's asked only when an answer can differ.
  const cartId = cart?.id;
  const cartVersion = cart ? `${cart.item_count}:${cart.subtotal}` : null;

  useEffect(() => {
    if (!cartId || !methodId || !cartVersion) return;
    let cancelled = false; // a newer question was asked before this answer came

    browserApi
      .POST("/api/checkout/preview/", {
        params: { header: cartHeaders() },
        body: { cart_id: cartId, shipping_method: methodId, discount_code: "" },
      })
      .then(({ data, error, response }) => {
        if (cancelled) return;
        if (data) {
          setTotals(data);
          setPreviewError(null);
          return;
        }
        const code = (error as { code?: string } | undefined)?.code;
        // The cart was ordered (another tab) or is gone: show it as it is now.
        if (response.status === 404 || code === "cart_not_active") refresh();
        setTotals(null);
        setPreviewError(previewErrorMessage(code));
      })
      .catch(() => {
        if (!cancelled) setPreviewError(previewErrorMessage(undefined));
      });

    return () => {
      cancelled = true;
    };
  }, [cartId, cartVersion, methodId, refresh]);

  if (!ready) {
    return <CheckoutSkeleton />;
  }

  const items = cart?.items ?? [];
  if (items.length === 0) {
    return (
      <div className={styles.empty}>
        <p>Korpa je prazna, pa nema šta da se poruči.</p>
        <Link href={ALL_PRODUCTS_HREF} className={styles.button}>
          Pogledaj proizvode
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.checkout}>
      <div className={styles.form}>
        <fieldset className={styles.section}>
          <legend className={styles.heading}>Način isporuke</legend>
          <div className={styles.methods}>
            {methods.map((method) => (
              <label key={method.id} className={styles.method}>
                <input
                  type="radio"
                  name="shipping_method"
                  value={method.id}
                  checked={method.id === methodId}
                  onChange={() => setMethodId(method.id)}
                  className={styles.radio}
                />
                <span className={styles.methodText}>
                  <span className={styles.methodName}>{method.name}</span>
                  <span className={styles.muted}>{methodNote(method)}</span>
                </span>
                <span className={styles.methodPrice}>
                  {Number(method.price) === 0 ? "Besplatno" : formatPrice(method.price)}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <section className={styles.section} aria-labelledby="payment-heading">
          <h2 id="payment-heading" className={styles.heading}>
            Plaćanje
          </h2>
          <p>Plaćanje pouzećem: gotovinom kuriru pri preuzimanju, ili u radnji ako preuzimaš lično.</p>
        </section>
      </div>

      <aside className={styles.summary} aria-labelledby="summary-heading">
        <div className={styles.summaryTop}>
          <h2 id="summary-heading" className={styles.heading}>
            Tvoja porudžbina
          </h2>
          <button type="button" className={styles.edit} onClick={openDrawer}>
            Izmeni korpu
          </button>
        </div>

        <ul className={styles.lines}>
          {items.map((item) => {
            const options = readAttributes(item.attributes)
              .map(([, value]) => value)
              .join(", ");
            return (
              <li key={item.id} className={styles.line}>
                <div className={styles.photo}>
                  {item.image && <Image src={item.image} alt="" fill sizes="4rem" />}
                  <span className={styles.quantity} aria-label={`Količina: ${item.quantity}`}>
                    {item.quantity}
                  </span>
                </div>
                <div>
                  <p>{item.product_name}</p>
                  {options && <p className={styles.muted}>{options}</p>}
                </div>
                <p>{formatPrice(item.line_total)}</p>
              </li>
            );
          })}
        </ul>

        {cart?.has_issues && (
          <p className={styles.problem}>
            Neki proizvodi u korpi nisu dostupni u toj količini. Otvori korpu i ispravi ih.
          </p>
        )}
        {previewError && <p className={styles.problem}>{previewError}</p>}

        {/* aria-live: a screen reader hears the new total after the method changes. */}
        <dl className={styles.totals} aria-live="polite">
          {totals ? (
            <>
              <div>
                <dt>Međuzbir</dt>
                <dd>{formatPrice(totals.subtotal)}</dd>
              </div>
              {Number(totals.discount_total) > 0 && (
                <div>
                  <dt>Popust</dt>
                  <dd>−{formatPrice(totals.discount_total)}</dd>
                </div>
              )}
              <div>
                <dt>Dostava</dt>
                <dd>{Number(totals.shipping_total) === 0 ? "Besplatno" : formatPrice(totals.shipping_total)}</dd>
              </div>
              {/* key: a new total fades in, so the change is noticed. */}
              <div key={totals.grand_total} className={styles.grandTotal}>
                <dt>Ukupno</dt>
                <dd>{formatPrice(totals.grand_total)}</dd>
              </div>
              <p className={styles.muted}>
                Sa uračunatim PDV-om ({Number(totals.tax_rate)}%): {formatPrice(totals.tax_total)}
              </p>
            </>
          ) : (
            !previewError && <TotalsSkeleton />
          )}
        </dl>
      </aside>
    </div>
  );
}

/** "2–3 radna dana", plus the free-shipping threshold and the shop's own note, if any. */
function methodNote(method: ShippingMethod) {
  const parts = [];
  // != null: the schema allows these to be missing as well as null.
  if (method.estimated_days_min != null && method.estimated_days_max != null) {
    parts.push(formatWorkingDays(method.estimated_days_min, method.estimated_days_max));
  }
  if (method.free_over != null) {
    parts.push(`besplatno od ${formatPrice(method.free_over)}`);
  }
  if (method.description) {
    parts.push(method.description);
  }
  return parts.join(", ");
}

function TotalsSkeleton() {
  return (
    <div className={styles.totalsSkeleton} aria-hidden="true">
      <span className="skeleton" />
      <span className="skeleton" />
      <span className="skeleton" />
    </div>
  );
}

/** While the cart loads: the same two columns, so nothing jumps when it arrives. */
function CheckoutSkeleton() {
  return (
    <div className={styles.checkout} aria-busy="true">
      <span className="visually-hidden">Učitavanje korpe…</span>
      <div className={styles.form}>
        <div className={`skeleton ${styles.blockSkeleton}`} />
      </div>
      <div className={styles.summary}>
        <div className={`skeleton ${styles.blockSkeleton}`} />
      </div>
    </div>
  );
}
