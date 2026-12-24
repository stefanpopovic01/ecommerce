import type { ProductStatus } from "./labels";
import type { ProductChanges, ProductDetail } from "./queries";

/** One "Tip kože: Suva" line. `id` only tells React which row is which while rows come and go. */
export type AttributeRow = { id: number; name: string; value: string };

export type ProductFormValues = {
  name: string;
  slug: string;
  status: ProductStatus;
  category: string; // "" = no category
  description: string;
  attributes: AttributeRow[];
  meta_title: string;
  meta_description: string;
};

let nextRowId = 0;
export const row = (name = "", value = ""): AttributeRow => ({ id: nextRowId++, name, value });

/** The form's starting values, from a product the API sent. */
export function formValues(product: ProductDetail): ProductFormValues {
  return {
    name: product.name,
    slug: product.slug,
    status: product.status ?? "draft",
    category: product.category?.id ?? "",
    description: product.description ?? "",
    attributes: attributeRows(product.attributes),
    meta_title: product.meta_title ?? "",
    meta_description: product.meta_description ?? "",
  };
}

/** A new product's starting values: empty, and a draft until it's ready to sell. */
export function emptyFormValues(): ProductFormValues {
  return {
    name: "",
    slug: "",
    status: "draft",
    category: "",
    description: "",
    attributes: [],
    meta_title: "",
    meta_description: "",
  };
}

// Serbian letters that don't split into a plain letter and an accent mark.
const LATIN: Record<string, string> = { đ: "dj", ł: "l", ß: "ss" };

/**
 * A product's address from its name: "Noćni serum 0,3%" becomes "nocni-serum-0-3".
 * Accents are dropped (č, ć → c; š → s; ž → z; đ → dj), anything else that isn't a
 * letter or digit becomes one hyphen.
 */
export function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[đłß]/g, (letter) => LATIN[letter])
    .normalize("NFD") // "ć" becomes "c" plus a separate accent mark...
    .replace(/[\u0300-\u036f]/g, "") // ...and the mark is dropped
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128)
    .replace(/-+$/, ""); // cutting at 128 can leave a hyphen at the end
}

/** Rows as the API keeps them, {"Tip kože": "Suva"}: trimmed, rows without a name dropped. */
export function attributesToApi(rows: AttributeRow[]) {
  const attributes: Record<string, string> = {};
  for (const { name, value } of rows) {
    if (name.trim()) attributes[name.trim()] = value.trim();
  }
  return attributes;
}

/** Rows from what the API sent (a product's or a variant's attributes). */
export function attributeRows(attributes: unknown): AttributeRow[] {
  if (typeof attributes !== "object" || attributes === null) return [];
  return Object.entries(attributes as Record<string, unknown>).map(([name, value]) => row(name, String(value)));
}

/** A row with a value needs a name, and two rows can't share one (the API keeps one value per name). */
export function checkAttributes(rows: AttributeRow[]) {
  const errors: Record<number, string> = {};
  const seen = new Set<string>();
  for (const { id, name, value } of rows) {
    const key = name.trim();
    if (!key && value.trim()) errors[id] = "Upišite naziv osobine.";
    else if (key && seen.has(key)) errors[id] = `Osobina „${key}” je već upisana iznad.`;
    seen.add(key);
  }
  return errors;
}

/** The values as the API takes them: trimmed, empty attribute rows dropped. */
export function toApi(values: ProductFormValues): Required<ProductChanges> {
  return {
    name: values.name.trim(),
    slug: values.slug.trim(),
    status: values.status,
    category: values.category || null,
    description: values.description.trim(),
    attributes: attributesToApi(values.attributes),
    meta_title: values.meta_title.trim(),
    meta_description: values.meta_description.trim(),
  };
}
