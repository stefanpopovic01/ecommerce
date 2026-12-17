"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ALL_PRODUCTS_HREF, productHref, readAttributes } from "@/lib/catalog";
import { lineIssueMessage } from "@/lib/cart-errors";
import { formatPrice } from "@/lib/format";

import { useCart } from "./CartProvider";
import styles from "./CartDrawer.module.css";

/**
 * The cart, sliding in from the right over any page. Opened by the bottle in the header
 * and after "Dodaj u korpu". Built on <dialog> with showModal(), like the mobile menu:
 * focus moves in and stays in, Escape closes it, the page behind can't be reached.
 */
export function CartDrawer() {
  const { cart, setQuantity, remove, drawerOpen, closeDrawer } = useCart();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [busyId, setBusyId] = useState<string | null>(null); // the line whose change is on its way
  const [lineError, setLineError] = useState<{ id: string; text: string } | null>(null);

  // The provider says open or closed; the dialog element is told here.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (drawerOpen && !element.open) element.showModal();
    if (!drawerOpen && element.open) element.close();
  }, [drawerOpen]);

  // The buttons use aria-disabled, not disabled: a disabled button loses keyboard focus,
  // and someone pressing + three times would have to find their place again each time.
  // So the check that a button may act is here.
  async function changeLine(itemId: string, allowed: boolean, send: () => Promise<string | null>) {
    if (!allowed || busyId) return false;
    setBusyId(itemId);
    setLineError(null);
    const error = await send();
    setBusyId(null);
    if (error) setLineError({ id: itemId, text: error });
    return !error;
  }

  async function removeLine(itemId: string) {
    const removed = await changeLine(itemId, true, () => remove(itemId));
    // The line and its button are gone: move focus somewhere that still exists.
    if (removed) title.current?.focus();
  }

  const items = cart?.items ?? [];

  return (
    <dialog
      ref={dialog}
      className={styles.drawer}
      aria-labelledby="cart-title"
      // Closed by Escape, the close button or code: tell the provider either way.
      onClose={() => {
        closeDrawer();
        setLineError(null);
      }}
      onClick={(event) => {
        const target = event.target as HTMLElement;
        // A click on the dimmed page around the panel lands on the dialog itself, since
        // .inner fills the panel. Following a link changes the page, not the dialog.
        if (target === dialog.current || target.closest("a")) dialog.current?.close();
      }}
    >
      <div className={styles.inner}>
        <div className={styles.top}>
          <h2 id="cart-title" className={styles.title} ref={title} tabIndex={-1}>
            Korpa
          </h2>
          <button type="button" className={styles.close} onClick={() => dialog.current?.close()}>
            Zatvori
          </button>
        </div>

        {items.length === 0 ? (
          <div className={styles.empty}>
            <p>Korpa je prazna.</p>
            <Link href={ALL_PRODUCTS_HREF} className={styles.button}>
              Pogledaj proizvode
            </Link>
          </div>
        ) : (
          <>
            <ul className={styles.lines}>
              {items.map((item) => {
                const busy = busyId === item.id;
                const canDecrease = !busy && item.quantity > 1;
                const canIncrease = !busy && item.quantity < item.available;
                const options = readAttributes(item.attributes)
                  .map(([, value]) => value)
                  .join(", ");
                const issue = lineIssueMessage(item.issue, item.available);

                return (
                  <li key={item.id} className={styles.line}>
                    <div className={styles.photo}>
                      {item.image && <Image src={item.image} alt="" fill sizes="5rem" />}
                    </div>

                    <div className={styles.details}>
                      <Link href={productHref(item.product_slug)} className={styles.name}>
                        {item.product_name}
                      </Link>
                      {options && <p className={styles.muted}>{options}</p>}
                      <p className={styles.muted}>{formatPrice(item.unit_price)} / kom.</p>

                      <div className={styles.controls}>
                        <div className={styles.stepper}>
                          <button
                            type="button"
                            aria-label={`Smanji količinu: ${item.product_name}`}
                            aria-disabled={!canDecrease}
                            onClick={() =>
                              changeLine(item.id, canDecrease, () => setQuantity(item.id, item.quantity - 1))
                            }
                          >
                            −
                          </button>
                          <span aria-label={`Količina: ${item.quantity}`}>{item.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Povećaj količinu: ${item.product_name}`}
                            aria-disabled={!canIncrease}
                            onClick={() =>
                              changeLine(item.id, canIncrease, () => setQuantity(item.id, item.quantity + 1))
                            }
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          className={styles.remove}
                          aria-disabled={busy}
                          aria-label={`Ukloni: ${item.product_name}`}
                          onClick={() => removeLine(item.id)}
                        >
                          Ukloni
                        </button>
                      </div>

                      {issue && <p className={styles.issue}>{issue}</p>}
                      {item.price_changed && !issue && (
                        <p className={styles.muted}>Cena se promenila otkako je proizvod dodat u korpu.</p>
                      )}
                      {lineError?.id === item.id && (
                        <p role="alert" className={styles.issue}>
                          {lineError.text}
                        </p>
                      )}
                    </div>

                    <p className={styles.total}>{formatPrice(item.line_total)}</p>
                  </li>
                );
              })}
            </ul>

            <div className={styles.bottom}>
              <p className={styles.subtotal}>
                <span>Ukupno</span>
                <span>{formatPrice(cart?.subtotal ?? "0")}</span>
              </p>
              <p className={styles.muted}>Dostava se računa pri poručivanju.</p>
              {cart?.has_issues ? (
                <>
                  <p className={styles.issue}>Pre poručivanja izmenite ili uklonite označene proizvode.</p>
                  <span className={`${styles.button} ${styles.checkout}`} aria-disabled="true">
                    Nastavi na poručivanje
                  </span>
                </>
              ) : (
                <Link href="/porucivanje" className={`${styles.button} ${styles.checkout}`}>
                  Nastavi na poručivanje
                </Link>
              )}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
