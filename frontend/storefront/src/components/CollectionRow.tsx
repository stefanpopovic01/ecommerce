import { api } from "@/lib/api/server";
import type { components } from "@/lib/api/schema";

import styles from "./CollectionRow.module.css";
import { ProductCard } from "./ProductCard";

type Collection = components["schemas"]["Collection"];

/**
 * One collection as a row of products on the home page. The collection's name and
 * description are the heading, so the shop renames a row in the admin, not in code.
 * If the collection has no products or the API is down, the row isn't shown.
 */
export async function CollectionRow({ collection }: { collection: Collection }) {
  const { data } = await api.GET("/api/products/", {
    params: { query: { collection: collection.slug } },
  });

  if (!data || data.results.length === 0) {
    return null;
  }

  const headingId = `collection-${collection.slug}`;

  return (
    <section className={`page-width ${styles.section}`} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.title}>
        {collection.name}
      </h2>
      {collection.description && <p className={styles.description}>{collection.description}</p>}

      <ul className={styles.row}>
        {data.results.slice(0, 4).map((product) => (
          <li key={product.id}>
            <ProductCard product={product} />
          </li>
        ))}
      </ul>
    </section>
  );
}
