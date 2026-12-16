import grid from "./ProductGrid.module.css";
import styles from "./ProductGridSkeleton.module.css";

/**
 * The grey outline of a product grid while it loads: ProductGrid's own columns and gaps,
 * and cards shaped like ProductCard (photo, category, name, price), so nothing jumps when
 * the real products replace it. Hidden from screen readers; the page around it says
 * that it's loading.
 */
export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul className={grid.grid} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <li key={index}>
          <span className={`skeleton ${styles.photo}`} />
          <span className={`skeleton ${styles.category}`} />
          <span className={`skeleton ${styles.name}`} />
          <span className={`skeleton ${styles.price}`} />
        </li>
      ))}
    </ul>
  );
}
