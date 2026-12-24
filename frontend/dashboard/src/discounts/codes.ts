/**
 * What a discount code means, in words: its status today, what it gives, when it's valid.
 * Plain functions with no React, so the list, the code's page and the form say it the same way.
 */
import { formatDateTime, formatMoney } from "../lib/format";

import type { DiscountCode, DiscountType } from "./queries";

export const TYPE_LABELS: Record<DiscountType, string> = {
  percentage: "Procenat",
  fixed_amount: "Iznos u dinarima",
  free_shipping: "Besplatna dostava",
};

/** Under each type in the form: what the customer gets. */
export const TYPE_HINTS: Record<DiscountType, string> = {
  percentage: "Procenat od cene proizvoda. Dostava se plaća normalno.",
  fixed_amount: "Toliko dinara manje za proizvode, najviše do njihove cene. Dostava se plaća normalno.",
  free_shipping: "Dostava se ne plaća. Cene proizvoda ostaju iste.",
};

/**
 * The code's state as checkout sees it right now, in the order checkout checks
 * (backend/discounts/services.py, check_code). Only "valid" codes work at checkout.
 */
export type CodeStatus = "valid" | "scheduled" | "expired" | "used_up" | "off";

export const STATUS_LABELS: Record<CodeStatus, string> = {
  valid: "Važi",
  scheduled: "Zakazan",
  expired: "Istekao",
  used_up: "Iskorišćen",
  off: "Isključen",
};

export function codeStatus(code: DiscountCode, now = new Date()): CodeStatus {
  if (!code.is_active) return "off";
  if (code.starts_at && now < new Date(code.starts_at)) return "scheduled";
  if (code.ends_at && now >= new Date(code.ends_at)) return "expired";
  if (code.usage_limit != null && code.times_used >= code.usage_limit) return "used_up";
  return "valid";
}

const number = new Intl.NumberFormat("sr-Latn-RS", { maximumFractionDigits: 2 });

/** "15%", "500,00 RSD" or "Besplatna dostava". */
export function benefitText(code: Pick<DiscountCode, "type" | "value">) {
  if (code.type === "percentage") return `${number.format(Number(code.value))}%`;
  if (code.type === "fixed_amount") return formatMoney(code.value ?? "0");
  return "Besplatna dostava";
}

/** "za porudžbine od 3.000,00 RSD", or "" without a minimum. */
export function minimumText(code: Pick<DiscountCode, "min_order_amount">) {
  return code.min_order_amount ? `za porudžbine od ${formatMoney(code.min_order_amount)}` : "";
}

/** "od 1. 1. 2027. 00:00 do 31. 1. 2027. 23:59", "do …", "od …" or "Bez roka". */
export function validityText(code: Pick<DiscountCode, "starts_at" | "ends_at">) {
  const parts = [];
  if (code.starts_at) parts.push(`od ${formatDateTime(code.starts_at)}`);
  if (code.ends_at) parts.push(`do ${formatDateTime(code.ends_at)}`);
  return parts.length > 0 ? parts.join(" ") : "Bez roka";
}

/** "12 / 100", or "12" without a limit. */
export function usesText(code: Pick<DiscountCode, "times_used" | "usage_limit">) {
  return code.usage_limit == null ? String(code.times_used) : `${code.times_used} / ${code.usage_limit}`;
}

// --- Times for <input type="datetime-local"> ------------------------------------------------

// The input shows and returns a time with no zone ("2027-01-31T23:59"). The panel reads it
// in the browser's zone, which for staff in Serbia is the shop's, and sends it with the
// zone attached (toISOString), so the server never has to guess.

/** An API timestamp -> "2027-01-31T23:59" in the browser's zone, or "" for none. */
export function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (part: number) => String(part).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** "2027-01-31T23:59" (the browser's zone) -> an API timestamp in UTC, or null for "". */
export function fromLocalInput(value: string) {
  return value ? new Date(value).toISOString() : null;
}

// --- A suggested code -----------------------------------------------------------------------

// No 0/O, 1/I/L: a customer copying the code from a story or a flyer can't mix them up.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Eight random characters, like "K7PXM2QD". crypto, not Math.random: codes shouldn't be guessable. */
export function suggestCode(length = 8) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  // 256 isn't a multiple of 31, so a few letters come up slightly more often. For a
  // discount code that's fine; it's still far too many combinations to guess.
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}
