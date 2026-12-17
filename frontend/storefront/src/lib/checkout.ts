/**
 * Checkout's refusals and field errors, in Serbian. The API's `detail` is English, for
 * developers; the customer reads these. See "Checkout error responses" in docs/decisions.md.
 */
import { shop } from "@/config/shop";
import { formatPrice } from "@/lib/format";

/** A refusal of the whole order (not of one field), by the API's `code`. */
export function checkoutErrorMessage(code: string | undefined, status: number) {
  switch (code) {
    case "price_changed":
      return "Cene su se u međuvremenu promenile. Proverite novi ukupan iznos pa poručite ponovo.";
    case "out_of_stock":
    case "over_limit":
      return "Neki proizvodi više nisu na stanju u toj količini. Otvorite korpu i ispravite ih.";
    case "unavailable":
      return "Neki proizvodi više nisu u prodaji. Otvorite korpu i uklonite ih.";
    case "shipping_method_unavailable":
      return "Ovaj način isporuke trenutno nije dostupan. Izaberite drugi.";
    case "address_required":
      return "Popunite adresu.";
    case "too_many_open_orders":
      return `Već imate porudžbine koje čekaju našu potvrdu. Javićemo Vam se uskoro, a za novu porudžbinu pišite nam na ${shop.contact.email}.`;
    case "cart_empty":
    case "cart_not_found":
    case "cart_not_active":
      return "Korpa se u međuvremenu promenila. Proverite je pa poručite ponovo.";
  }
  if (status === 429) {
    return "Previše pokušaja za kratko vreme. Sačekajte malo pa pokušajte ponovo.";
  }
  return "Porudžbina nije poslata. Proverite vezu sa internetom i pokušajte ponovo.";
}

export type DiscountRefusal = { code?: string; min_order_amount?: string };

/** The API refused the discount code (its codes all start with discount_). */
export function isDiscountRefusal(refusal: DiscountRefusal | undefined) {
  return refusal?.code?.startsWith("discount_") ?? false;
}

export function discountErrorMessage(refusal: DiscountRefusal) {
  switch (refusal.code) {
    case "discount_not_found":
      return "Ovaj kod ne postoji. Proverite da li je dobro unet.";
    case "discount_not_started":
      return "Ovaj kod još ne važi.";
    case "discount_min_order":
      return refusal.min_order_amount
        ? `Kod važi za porudžbine od ${formatPrice(refusal.min_order_amount)}.`
        : "Porudžbina je premala za ovaj kod.";
    case "discount_used_up":
      return "Ovaj kod je iskorišćen.";
    case "discount_already_used":
      return "Ovaj kod ste već iskoristili.";
    default:
      return "Ovaj kod više ne važi."; // inactive, expired
  }
}

/** A field the API refused (it checks everything again, whatever the browser checked). */
function fieldErrorMessage(field: string) {
  switch (field) {
    case "email":
      return "Unesite ispravnu email adresu, npr. ime@primer.rs.";
    case "phone":
      return "Unesite ispravan broj telefona, npr. 060 123 4567.";
    case "country":
      return "Dostavljamo samo na adrese u Srbiji.";
    case "customer_note":
      return "Napomena može imati najviše 500 znakova.";
    default:
      return "Proverite ovo polje.";
  }
}

export type FieldErrors = Record<string, string>;

/**
 * DRF's field errors are nested like the request: {"phone": [...], "shipping_address":
 * {"city": [...]}}. They become one flat map, keyed like the form's input names
 * ("phone", "shipping_address.city"), so each input can find its own message.
 */
export function readFieldErrors(body: unknown, prefix = ""): FieldErrors {
  const errors: FieldErrors = {};
  if (!body || typeof body !== "object" || "code" in body) return errors;
  for (const [key, value] of Object.entries(body)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(value)) {
      errors[name] = fieldErrorMessage(key);
    } else if (value && typeof value === "object") {
      Object.assign(errors, readFieldErrors(value, name));
    } else if (typeof value === "string") {
      errors[name] = fieldErrorMessage(key); // our own validate() sends some as plain strings
    }
  }
  return errors;
}
