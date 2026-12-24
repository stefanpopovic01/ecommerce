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
  const attributes =
    typeof product.attributes === "object" && product.attributes !== null
      ? Object.entries(product.attributes as Record<string, unknown>).map(([name, value]) => row(name, String(value)))
      : [];
  return {
    name: product.name,
    slug: product.slug,
    status: product.status ?? "draft",
    category: product.category?.id ?? "",
    description: product.description ?? "",
    attributes,
    meta_title: product.meta_title ?? "",
    meta_description: product.meta_description ?? "",
  };
}

/** The values as the API takes them: trimmed, empty attribute rows dropped. */
export function toApi(values: ProductFormValues): Required<ProductChanges> {
  const attributes: Record<string, string> = {};
  for (const { name, value } of values.attributes) {
    if (name.trim()) attributes[name.trim()] = value.trim();
  }
  return {
    name: values.name.trim(),
    slug: values.slug.trim(),
    status: values.status,
    category: values.category || null,
    description: values.description.trim(),
    attributes,
    meta_title: values.meta_title.trim(),
    meta_description: values.meta_description.trim(),
  };
}
