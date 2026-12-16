import { api } from "@/lib/api/server";

import styles from "./BestSellers.module.css";
import { ProductCard } from "./ProductCard";

// The collection the shop fills in the admin. Its name and description are the section's
// heading, so the client can rename it without touching code.
const COLLECTION = "najprodavanije";

/**
 * A row of the shop's best-selling products on the home page.
 * If the collection is missing, empty or the API is down, the section isn't shown:
 * the home page still works, just without this row.
 */
export async function BestSellers() {
  const [collection, products] = await Promise.all([
    api.GET("/api/collections/{slug}/", { params: { path: { slug: COLLECTION } } }),
    api.GET("/api/products/", { params: { query: { collection: COLLECTION } } }),
  ]);

  if (!collection.data || !products.data || products.data.results.length === 0) {
    return null;
  }

  return (
    <section className={`page-width ${styles.section}`} aria-labelledby="najprodavanije">
      <h2 id="najprodavanije" className={styles.title}>
        {collection.data.name}
      </h2>
      {collection.data.description && <p className={styles.description}>{collection.data.description}</p>}

      <ul className={styles.row}>
        {products.data.results.slice(0, 4).map((product) => (
          <li key={product.id}>
            <ProductCard product={product} />
          </li>
        ))}
      </ul>
    </section>
  );
}
