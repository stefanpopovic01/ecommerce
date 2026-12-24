import { variantText } from "../orders/details";

import { attributeRows, attributesToApi, checkAttributes, type AttributeRow } from "./productValues";
import type { Variant } from "./queries";

/** One variant's fields as the form holds them: text, as typed. */
export type VariantValues = {
  attributes: AttributeRow[];
  sku: string;
  price: string;
  compareAt: string; // "" = not on sale
  weight: string; // "" = not entered
  isActive: boolean;
  stock: string; // only for a new variant
};

export type VariantField = "sku" | "price" | "compare_at_price" | "weight_grams" | "is_active" | "stock" | "attributes";

/** What's wrong with one variant: field messages, and attribute rows by row id. */
export type VariantProblems = { fields: Partial<Record<VariantField, string>>; rows: Record<number, string> };

export const NO_PROBLEMS: VariantProblems = { fields: {}, rows: {} };

/** A variant's values to start from: an existing one to edit, or empty for a new one. */
export function variantValues(variant: Variant | null): VariantValues {
  return {
    attributes: attributeRows(variant?.attributes),
    sku: variant?.sku ?? "",
    price: variant?.price ?? "",
    compareAt: variant?.compare_at_price ?? "",
    weight: variant?.weight_grams?.toString() ?? "",
    isActive: variant?.is_active ?? true,
    stock: "0",
  };
}

/** The fields as the API takes them (stock apart: only a new variant has it). */
export function variantToApi(values: VariantValues) {
  return {
    sku: values.sku.trim(),
    price: values.price.trim(),
    compare_at_price: values.compareAt.trim() || null,
    attributes: attributesToApi(values.attributes),
    weight_grams: values.weight.trim() === "" ? null : Number(values.weight),
    is_active: values.isActive,
  };
}

/** The starting stock to send: only for someone allowed to change stock (the API refuses it otherwise). */
export function startingStock(values: VariantValues, canSetStock: boolean) {
  return canSetStock ? Number(values.stock || 0) : 0;
}

const COMPARE_TOO_LOW = "Stara cena mora biti veća od cene.";

/**
 * What the form can see is wrong before sending: attribute rows, and an original price
 * that isn't higher than the price. The API checks the price rule too.
 */
export function checkVariant(values: VariantValues): VariantProblems {
  const fields: VariantProblems["fields"] = {};
  const price = values.price.trim();
  const compare = values.compareAt.trim();
  if (price !== "" && compare !== "" && Number(compare) <= Number(price)) fields.compare_at_price = COMPARE_TOO_LOW;
  return { fields, rows: checkAttributes(values.attributes) };
}

export function hasProblems(problems: VariantProblems) {
  return Object.keys(problems.fields).length > 0 || Object.keys(problems.rows).length > 0;
}

/** The API's errors for one variant ({"sku": [...]}), in Serbian: what's wrong and what to do. */
export function variantErrorMessages(errors: unknown): VariantProblems["fields"] {
  if (typeof errors !== "object" || errors === null) return {};
  const known: Record<VariantField, string> = {
    sku: "Ova šifra je zauzeta. Svaka varijanta mora imati svoju.",
    price: "Upišite cenu: 0 ili više.",
    compare_at_price: COMPARE_TOO_LOW,
    weight_grams: "Upišite težinu u celim gramima.",
    is_active:
      "Ovo je poslednja aktivna varijanta aktivnog proizvoda, pa bi proizvod ostao bez ičega za prodaju. Prvo prebacite proizvod u nacrt.",
    stock: "Vaša uloga ne može da dodaje stanje. Ostavite 0, a robu će uneti magacin.",
    attributes: "Osobine nisu ispravne.",
  };
  const messages: VariantProblems["fields"] = {};
  for (const field of Object.keys(errors)) {
    if (field in known) messages[field as VariantField] = known[field as VariantField];
  }
  return messages;
}

/** "Zapremina: 30 ml", or the plain name for a product's only, attribute-less variant. */
export function variantLabel(variant: Variant) {
  return variantText(variant.attributes) || "Osnovna varijanta";
}
