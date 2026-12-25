/**
 * A shipping method in words, the way checkout says it (frontend/storefront: Checkout.tsx
 * and lib/format.ts), so staff see what customers see.
 */
import { formatMoney } from "../lib/format";

import type { ShippingMethod } from "./queries";

const plural = new Intl.PluralRules("sr-Latn-RS");

/** "2–3 radna dana", "1 radni dan", "5 radnih dana"; "" unless both are set (checkout shows it only then). */
export function daysText(method: Pick<ShippingMethod, "estimated_days_min" | "estimated_days_max">) {
  const { estimated_days_min: min, estimated_days_max: max } = method;
  if (min == null || max == null) return "";
  const days = min === max ? `${max}` : `${min}–${max}`;
  const form = plural.select(max); // the word follows the last number: "2–5 radnih dana"
  return `${days} ${form === "one" ? "radni dan" : form === "few" ? "radna dana" : "radnih dana"}`;
}

/** "450,00 RSD", or "Besplatno" for a method that costs nothing. */
export function priceText(method: Pick<ShippingMethod, "price">) {
  return Number(method.price) === 0 ? "Besplatno" : formatMoney(method.price);
}

/** "besplatno od 5.000,00 RSD", or "" when it's never free (or always is). */
export function freeOverText(method: Pick<ShippingMethod, "price" | "free_over">) {
  return method.free_over && Number(method.price) > 0 ? `besplatno od ${formatMoney(method.free_over)}` : "";
}

/** The next sort_order: a new method goes last. */
export function lastSortOrder(methods: ShippingMethod[]) {
  return methods.reduce((highest, method) => Math.max(highest, method.sort_order ?? 0), -1) + 1;
}
