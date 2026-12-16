import type { components } from "@/lib/api/schema";

import { ProductCard } from "./ProductCard";
import styles from "./ProductRow.module.css";

type Product = components["schemas"]["ProductList"];

// The row has four columns on desktop; more cards would wrap onto a second line.
const MAX_CARDS = 4;

type Props = {
  id: string; // for the heading, so the section can point to it (aria-labelledby)
  title: string;
  description?: string;
  products: Product[];
};

/**
 * A heading and up to four product cards side by side (a swipeable row on phones).
 * Only shows what it's given: each home section fetches its own products and passes them here.
 */
export function ProductRow({ id, title, description, products }: Props) {
  return (
    <section className={`page-width ${styles.section}`} aria-labelledby={id}>
      <h2 id={id} className={styles.title}>
        {title}
      </h2>
      {description && <p className={styles.description}>{description}</p>}

      <ul className={styles.row}>
        {products.slice(0, MAX_CARDS).map((product) => (
          <li key={product.id}>
            <ProductCard product={product} />
          </li>
        ))}
      </ul>
    </section>
  );
}
