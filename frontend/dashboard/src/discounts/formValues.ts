/**
 * The discount form's values, and the way to and from the API. Inputs hold text (an empty
 * number box is "", not 0), so the form keeps strings and converts only when sending.
 */
import { ApiError } from "../lib/api/query";

import { fromLocalInput, toLocalInput } from "./codes";
import type { DiscountChanges, DiscountCode, DiscountType } from "./queries";

export type DiscountFormValues = {
  code: string;
  description: string;
  type: DiscountType;
  value: string;
  min_order_amount: string; // "" = no minimum
  starts_at: string; // "2027-01-01T00:00" in the browser's zone, "" = from now
  ends_at: string; // "" = no end
  usage_limit: string; // "" = unlimited
  usage_limit_per_email: string; // "" = unlimited
  is_active: boolean;
};

export const EMPTY_FORM: DiscountFormValues = {
  code: "",
  description: "",
  type: "percentage",
  value: "",
  min_order_amount: "",
  starts_at: "",
  ends_at: "",
  usage_limit: "",
  usage_limit_per_email: "",
  is_active: true,
};

/** "15.00" -> "15", "12.50" -> "12.5": the number box shows what was typed, not the database's decimals. */
function plain(amount: string | null | undefined) {
  return amount ? String(Number(amount)) : "";
}

export function formValues(code: DiscountCode): DiscountFormValues {
  return {
    code: code.code,
    description: code.description ?? "",
    type: code.type,
    value: code.type === "free_shipping" ? "" : plain(code.value),
    min_order_amount: plain(code.min_order_amount),
    starts_at: toLocalInput(code.starts_at),
    ends_at: toLocalInput(code.ends_at),
    usage_limit: code.usage_limit == null ? "" : String(code.usage_limit),
    usage_limit_per_email: code.usage_limit_per_email == null ? "" : String(code.usage_limit_per_email),
    is_active: code.is_active ?? true,
  };
}

/** The values as the API takes them. Empty means "none" (null), never 0. */
export function toApi(values: DiscountFormValues): DiscountChanges {
  const limit = (text: string) => (text.trim() === "" ? null : Number(text));
  return {
    code: values.code.trim().toUpperCase(),
    description: values.description.trim(),
    type: values.type,
    // Free shipping has no amount; the server stores 0 for it whatever is sent.
    value: values.type === "free_shipping" ? "0" : values.value.trim(),
    min_order_amount: values.min_order_amount.trim() || null,
    starts_at: fromLocalInput(values.starts_at),
    ends_at: fromLocalInput(values.ends_at),
    usage_limit: limit(values.usage_limit),
    usage_limit_per_email: limit(values.usage_limit_per_email),
    is_active: values.is_active,
  };
}

/**
 * Only what differs from the values the page opened with, so a field someone else changed
 * meanwhile isn't overwritten with the old value shown here.
 */
export function changedFields(initial: DiscountFormValues, values: DiscountFormValues): DiscountChanges {
  const before: Record<string, unknown> = toApi(initial);
  return Object.fromEntries(
    Object.entries(toApi(values)).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(before[field])),
  );
}

/** Checks the browser's own rules (required, min, max) can't do. Field -> Serbian message. */
export function checkValues(values: DiscountFormValues): Partial<Record<keyof DiscountFormValues, string>> {
  const errors: Partial<Record<keyof DiscountFormValues, string>> = {};
  if (values.starts_at && values.ends_at && values.ends_at <= values.starts_at) {
    // Same format on both sides ("YYYY-MM-DDTHH:mm"), so comparing the text compares the times.
    errors.ends_at = "Kraj mora biti posle početka.";
  }
  return errors;
}

/**
 * The API's 400 names the wrong fields, in English (backend/discounts/staff_serializers.py).
 * Each known case gets Serbian text that says what to do.
 */
export function apiErrors(error: Error | null): Partial<Record<keyof DiscountFormValues, string>> {
  if (!(error instanceof ApiError) || error.status !== 400) return {};
  if (typeof error.body !== "object" || error.body === null) return {};
  const body = error.body as Record<string, unknown>;
  const says = (field: string, text: string) => JSON.stringify(body[field] ?? "").includes(text);

  const errors: Partial<Record<keyof DiscountFormValues, string>> = {};
  for (const field of Object.keys(body) as (keyof DiscountFormValues)[]) {
    if (says(field, "after the code has been used")) {
      errors[field] = "Kod je u međuvremenu iskorišćen, pa ovo više ne može da se menja. Napravite novi kod.";
    } else if (field === "code") {
      errors.code = says("code", "already exists")
        ? "Ovaj kod već postoji. Izaberite drugi."
        : "Od 3 do 50 znakova: slova bez kvačica, brojevi, crtica i donja crta.";
    } else if (field === "value") {
      errors.value = says("value", "more than 100") ? "Procenat ne može biti veći od 100." : "Unesite iznos veći od 0.";
    } else if (field === "ends_at") {
      errors.ends_at = "Kraj mora biti posle početka.";
    } else if (field === "min_order_amount") {
      errors.min_order_amount = "Unesite iznos veći od 0 ili ostavite prazno.";
    } else if (field === "usage_limit" || field === "usage_limit_per_email") {
      errors[field] = "Unesite ceo broj veći od 0 ili ostavite prazno.";
    } else {
      errors[field] = "Proverite ovu vrednost.";
    }
  }
  return errors;
}
