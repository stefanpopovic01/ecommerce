import { api } from "@/lib/api/server";

import { ProductRow } from "./ProductRow";

type Props = {
  categorySlug: string;
  parentSlug?: string; // the category above it ("Nega lica" for "Čišćenje"), if there is one
  currentSlug: string; // the product being shown, left out of the row
};

/**
 * "Možda ti se svidi" under a product: up to four other products, so a visitor who landed
 * on one product from a search gets a next click instead of a dead end.
 *
 * Its own category comes first. A small category ("Setovi" has two products) would leave
 * one lonely card, so the row is topped up from the category above it, or from the whole
 * shop when there's none. Both lists are asked for at the same time, so the top-up costs
 * no extra wait. Nothing to show, or the API down: no row; the product page works without it.
 */
export async function RelatedProducts({ categorySlug, parentSlug, currentSlug }: Props) {
  const [own, wider] = await Promise.all([
    api.GET("/api/products/", { params: { query: { category: categorySlug } } }),
    api.GET("/api/products/", { params: { query: parentSlug ? { category: parentSlug } : {} } }),
  ]);

  const candidates = [...(own.data?.results ?? []), ...(wider.data?.results ?? [])];
  // The wider list includes the category's own products again: keep each product once.
  const seen = new Set([currentSlug]);
  const others = candidates.filter((product) => {
    if (seen.has(product.slug)) return false;
    seen.add(product.slug);
    return true;
  });

  if (others.length === 0) {
    return null;
  }

  return <ProductRow id="related-products" title="Možda Vam se svidi" products={others} />;
}
