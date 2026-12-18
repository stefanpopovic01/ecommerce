"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { browserApi } from "@/lib/api/browser";
import type { components } from "@/lib/api/schema";
import { cartHeaders } from "@/lib/cart-token";
import { ALL_PRODUCTS_HREF, readAttributes } from "@/lib/catalog";
import {
  checkoutErrorMessage,
  type DiscountRefusal,
  discountErrorMessage,
  type FieldErrors,
  isDiscountRefusal,
  readFieldErrors,
} from "@/lib/checkout";
import { formatPrice, formatWorkingDays, localPhone } from "@/lib/format";
import { customerOrderHref, guestOrderHref } from "@/lib/orders";

import { useAccount } from "./AccountProvider";
import { AddressFields, readAddress } from "./AddressFields";
import { useCart } from "./CartProvider";
import styles from "./Checkout.module.css";
import { DiscountCodeField } from "./DiscountCodeField";
import fieldStyles from "./FormField.module.css";
import { FormField } from "./FormField";
import { NEW_ADDRESS, SavedAddressPicker } from "./SavedAddressPicker";
import { defaultAddress, useSavedAddresses } from "./useSavedAddresses";

type ShippingMethod = components["schemas"]["ShippingMethod"];
type Totals = components["schemas"]["Totals"];

type Props = {
  methods: ShippingMethod[];
};

// Preview refusals, in Serbian. The API's `detail` is English, for developers.
function previewErrorMessage(code: string | undefined) {
  switch (code) {
    case "unavailable":
      return "Neki proizvodi više nisu u prodaji. Uklonite ih iz korpe pa nastavite.";
    case "shipping_method_unavailable":
      return "Ovaj način isporuke trenutno nije dostupan. Izaberite drugi.";
    default:
      return "Ukupan iznos trenutno ne možemo da izračunamo. Osvežite stranicu ili pokušajte malo kasnije.";
  }
}

/**
 * The checkout form and the order summary beside it. The money always comes from the
 * API: preview returns what checkout would charge for this cart and shipping method,
 * and it's asked again whenever either changes. The browser never adds prices up.
 */
export function Checkout({ methods }: Props) {
  const { cart, ready, refresh, openDrawer } = useCart();
  // A logged-in customer starts with their email, phone and default address filled in.
  const { user, ready: accountReady } = useAccount();
  const { addresses, failed: addressesFailed } = useSavedAddresses(user !== null);
  // Which saved address each block was set to; null until the customer picks, which means
  // "the default one". Choosing re-creates the fields below with that address's values.
  const [shippingChoice, setShippingChoice] = useState<string | null>(null);
  const [billingChoice, setBillingChoice] = useState<string | null>(null);
  const [methodId, setMethodId] = useState(methods[0]?.id);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  // Raised to ask preview again when nothing else changed (checkout said prices moved).
  const [previewRound, setPreviewRound] = useState(0);

  // The code preview is asked with: preview checks it, and checkout gets the same one.
  const [discountCode, setDiscountCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);

  const [billingSame, setBillingSame] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [placedNumber, setPlacedNumber] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();

  const method = methods.find((option) => option.id === methodId);
  const needsAddress = method?.requires_address ?? true;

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
        body: { cart_id: cartId, shipping_method: methodId, discount_code: discountCode, email: typedEmail(form.current) },
      })
      .then(({ data, error, response }) => {
        if (cancelled) return;
        if (data) {
          setTotals(data);
          setPreviewError(null);
          return;
        }
        const refusal = error as DiscountRefusal | undefined;
        if (isDiscountRefusal(refusal)) {
          // The code is refused (now, or after the cart changed under it): say why and
          // drop it. That change runs this effect again, for the totals without it.
          setCodeError(discountErrorMessage(refusal!));
          setDiscountCode("");
          return;
        }
        const code = refusal?.code;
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
  }, [cartId, cartVersion, methodId, discountCode, previewRound, refresh]);

  function applyCode(code: string) {
    setCodeError(null);
    setDiscountCode(code);
  }

  // After the API refused some fields, take the customer to the first one.
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [fieldErrors]);

  async function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); // the browser has checked the required fields by now
    if (submitting || !cartId || !methodId || cart?.has_issues) return;
    if (!totals) {
      setFormError("Sačekajte da se izračuna ukupan iznos.");
      return;
    }

    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    // Pickup has no delivery address to copy, so billing is always its own there.
    const sameAsShipping = needsAddress && billingSame;

    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const { data: placed, error, response } = await browserApi.POST("/api/checkout/", {
        params: { header: cartHeaders() },
        body: {
          cart_id: cartId,
          email: text("email"),
          phone: text("phone"),
          shipping_method: methodId,
          shipping_address: needsAddress ? readAddress(data, "shipping") : undefined,
          billing_same_as_shipping: sameAsShipping,
          billing_address: sameAsShipping ? undefined : readAddress(data, "billing"),
          customer_note: text("customer_note"),
          discount_code: discountCode,
          // The total the customer is looking at. If today's prices give another one,
          // checkout refuses (price_changed) instead of charging what they didn't see.
          expected_total: totals.grand_total,
        },
      });

      if (placed) {
        setPlacedNumber(placed.order_number);
        refresh(); // the cart is ordered now: the provider forgets it and the bottle empties
        // replace, not push: Back shouldn't return to a checkout whose cart is gone.
        // A guest gets the signed token the confirmation email links with; a customer
        // (once there's a login) has the order in their account.
        router.replace(
          placed.guest_token ? guestOrderHref(placed.guest_token) : customerOrderHref(placed.order_number),
        );
        return;
      }

      const fields = readFieldErrors(error);
      if (Object.keys(fields).length > 0) {
        setFieldErrors(fields);
        setFormError("Proverite označena polja.");
        return;
      }

      const refusal = error as DiscountRefusal | undefined;
      if (isDiscountRefusal(refusal)) {
        // Checked again at checkout, with the phone too: the code went, so the total changed.
        setCodeError(discountErrorMessage(refusal!));
        setDiscountCode(""); // preview runs again without it
        setFormError("Kod za popust ne može da se primeni, pa se ukupan iznos promenio. Proverite ga pa poručite ponovo.");
        return;
      }

      const code = refusal?.code;
      if (code === "price_changed") {
        setPreviewRound((round) => round + 1); // show the new totals
      } else if (code !== "too_many_open_orders" && response.status !== 429) {
        refresh(); // stock or the cart itself changed: show the cart as it is now
      }
      setFormError(checkoutErrorMessage(code, response.status));
    } catch {
      setFormError(checkoutErrorMessage(undefined, 0)); // the request never reached the API
    } finally {
      setSubmitting(false);
    }
  }

  // Before the empty-cart check: once the order is placed, the cart is empty on purpose.
  // Shown only for the moment until the order's page opens.
  if (placedNumber) {
    return <p className={styles.placed}>Porudžbina {placedNumber} je primljena. Otvaramo je…</p>;
  }

  // The fields take their starting values when they first appear (they're not controlled),
  // so the form waits until the customer and their addresses are known.
  const addressesLoading = user !== null && addresses === null && !addressesFailed;
  if (!ready || !accountReady || addressesLoading) {
    return <CheckoutSkeleton />;
  }

  const saved = addresses ?? [];
  const shippingId = shippingChoice ?? defaultAddress(addresses, "shipping")?.id ?? NEW_ADDRESS;
  const billingId = billingChoice ?? defaultAddress(addresses, "billing")?.id ?? NEW_ADDRESS;
  const savedById = (id: string) => saved.find((address) => address.id === id) ?? null;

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
      <form id="checkout-form" ref={form} className={styles.form} onSubmit={placeOrder}>
        <fieldset className={styles.section}>
          <legend className={styles.heading}>Kontakt</legend>
          <div className={styles.fields}>
            <FormField
              label="Email"
              name="email"
              type="email"
              autoComplete="email"
              defaultValue={user?.email ?? ""}
              required
              maxLength={254}
              hint="Na nju šaljemo potvrdu porudžbine."
              error={fieldErrors.email}
            />
            <FormField
              label="Telefon"
              name="phone"
              type="tel"
              autoComplete="tel"
              defaultValue={localPhone(user?.phone)}
              required
              maxLength={32}
              hint="Zovemo Vas da potvrdimo porudžbinu, a kurir pre dostave."
              error={fieldErrors.phone}
            />
          </div>
        </fieldset>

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

        {needsAddress && (
          <fieldset className={styles.section}>
            <legend className={styles.heading}>Adresa za dostavu</legend>
            <div className={styles.fields}>
              {saved.length > 0 && (
                <SavedAddressPicker id="saved-shipping" addresses={saved} value={shippingId} onChange={setShippingChoice} />
              )}
              <AddressFields key={shippingId} section="shipping" errors={fieldErrors} defaults={savedById(shippingId)} />
            </div>
          </fieldset>
        )}

        <fieldset className={styles.section}>
          <legend className={styles.heading}>Podaci za račun</legend>
          {needsAddress ? (
            <label className={styles.check}>
              <input type="checkbox" checked={billingSame} onChange={(event) => setBillingSame(event.target.checked)} />
              Isti kao adresa za dostavu
            </label>
          ) : (
            <p className={`${styles.muted} ${styles.intro}`}>Ime i adresa na koje izdajemo račun.</p>
          )}
          {(!needsAddress || !billingSame) && (
            <div className={styles.fields}>
              {saved.length > 0 && (
                <SavedAddressPicker id="saved-billing" addresses={saved} value={billingId} onChange={setBillingChoice} />
              )}
              <AddressFields key={billingId} section="billing" errors={fieldErrors} defaults={savedById(billingId)} />
            </div>
          )}
        </fieldset>

        <section className={styles.section} aria-labelledby="payment-heading">
          <h2 id="payment-heading" className={styles.heading}>
            Plaćanje
          </h2>
          <p>Plaćanje pouzećem: gotovinom kuriru pri preuzimanju, ili u radnji ako preuzimate lično.</p>
        </section>

        <div className={fieldStyles.field}>
          <label htmlFor="field-customer_note" className={fieldStyles.label}>
            Napomena <span className={fieldStyles.optional}>(nije obavezno)</span>
          </label>
          <textarea
            id="field-customer_note"
            name="customer_note"
            rows={3}
            maxLength={500}
            className={fieldStyles.input}
            aria-invalid={fieldErrors.customer_note ? true : undefined}
          />
          {fieldErrors.customer_note && <p className={fieldStyles.error}>{fieldErrors.customer_note}</p>}
        </div>
      </form>

      <aside className={styles.summary} aria-labelledby="summary-heading">
        <div className={styles.summaryTop}>
          <h2 id="summary-heading" className={styles.heading}>
            Vaša porudžbina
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
            Neki proizvodi u korpi nisu dostupni u toj količini. Otvorite korpu i ispravite ih.
          </p>
        )}
        {previewError && <p className={styles.problem}>{previewError}</p>}

        <DiscountCodeField
          applied={totals?.discount_code ?? null}
          // Asked, but no answer with it yet.
          checking={discountCode !== "" && totals?.discount_code == null}
          error={codeError}
          onApply={applyCode}
          onRemove={() => setDiscountCode("")}
        />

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
                  <dt>Popust ({totals.discount_code})</dt>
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

        {/* role="alert": read out at once, the customer is waiting for an answer. */}
        {formError && (
          <p role="alert" className={styles.problem}>
            {formError}
          </p>
        )}

        {/* Outside the <form> in the page, so form="checkout-form" ties it to the form.
            aria-disabled, not disabled, while sending: the button keeps focus. */}
        <button
          type="submit"
          form="checkout-form"
          className={styles.submit}
          aria-disabled={submitting || !totals || cart?.has_issues}
        >
          {submitting ? "Šaljem porudžbinu…" : "Poruči"}
        </button>
        <p className={`${styles.muted} ${styles.terms}`}>
          Poručivanjem prihvatate <Link href="/uslovi-kupovine">Uslove kupovine</Link>.
        </p>
      </aside>
    </div>
  );
}

/**
 * The email typed so far, if it's a whole address: preview then also checks a code's
 * once-per-customer limit, so "already used" shows before ordering, not at the end.
 * Read from the form when preview is asked, so typing doesn't send a request per letter.
 */
function typedEmail(form: HTMLFormElement | null) {
  const input = form?.elements.namedItem("email");
  return input instanceof HTMLInputElement && input.value && input.validity.valid ? input.value.trim() : "";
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
