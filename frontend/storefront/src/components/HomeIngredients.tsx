import { shop } from "@/config/shop";
import { api } from "@/lib/api/server";
import { productHref } from "@/lib/catalog";
import { formatPrice } from "@/lib/format";

import styles from "./HomeIngredients.module.css";
import { Reveal } from "./Reveal";
import { IngredientsExplorer, type Ingredient } from "./IngredientsExplorer";

// An ingredient as shop.ts gives it: the product is still just a slug.
type IngredientInShop = Omit<Ingredient, "product"> & { product: string };

/**
 * "Sastojci, sloj po sloj": the shop's key ingredients on a skin diagram, each with the
 * product that has it. The text is in shop.ts; a shop without ingredients gets no section.
 */
export async function HomeIngredients() {
  const { title, intro } = shop.ingredients;
  // A plain list: shop.ts's `as const` would type it as exactly these five.
  const items: readonly IngredientInShop[] = shop.ingredients.items;
  if (items.length === 0) {
    return null;
  }

  // One request per product, all at the same time.
  const products = await Promise.all(items.map((item) => getProductSummary(item.product)));
  const ingredients: Ingredient[] = items.map((item, i) => ({ ...item, product: products[i] }));

  return (
    <Reveal>
      <section className={`page-width ${styles.section}`} aria-labelledby="home-ingredients">
        <h2 id="home-ingredients" className={styles.title}>
          {title}
        </h2>
        <p className={styles.intro}>{intro}</p>
        <IngredientsExplorer ingredients={ingredients} />
      </section>
    </Reveal>
  );
}

/**
 * What the small product card needs: name, link, price and first photo. null when the
 * product doesn't exist or isn't for sale (a draft, or no active variants), so the
 * ingredient is then shown without a product.
 */
async function getProductSummary(slug: string): Promise<Ingredient["product"]> {
  const { data } = await api.GET("/api/products/{slug}/", { params: { path: { slug } } });
  if (!data || data.variants.length === 0) {
    return null;
  }

  // Sizes can cost different amounts: show the lowest, with "od" when there's a choice.
  const prices = data.variants.map((variant) => variant.price);
  const lowest = prices.reduce((a, b) => (Number(b) < Number(a) ? b : a));
  const hasRange = prices.some((price) => Number(price) !== Number(lowest));

  return {
    name: data.name,
    href: productHref(data.slug),
    price: `${hasRange ? "od " : ""}${formatPrice(lowest)}`,
    image: data.images[0]?.public_id ?? null,
  };
}
