import type { components } from "@/lib/api/schema";

import styles from "./ProductGrid.module.css";
import { ProductCard } from "./ProductCard";

type Product = components["schemas"]["ProductList"];

/** A page of products in a grid: four columns on desktop, two on phones. */
export function ProductGrid({ products }: { products: Product[] }) {
  return (
    <ul className={styles.grid}>
      {products.map((product) => (
        <li key={product.id}>
          <ProductCard product={product} />
        </li>
      ))}
    </ul>
  );
}
