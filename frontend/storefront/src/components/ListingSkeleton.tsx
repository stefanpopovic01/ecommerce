import page from "./Listing.module.css";
import { ProductGridSkeleton } from "./ProductGridSkeleton";
import styles from "./ListingSkeleton.module.css";

type Props = {
  description?: boolean; // a line under the heading (collections usually have one)
  subcategories?: boolean; // the row of subcategory pills (categories)
};

/**
 * A listing page's outline in grey, for its loading.tsx: shown the moment a link is
 * clicked, until the server has the page ready, with the header and footer staying in
 * place around it. It uses the page's own spacing classes, so each shape sits where the
 * real thing will appear.
 */
export function ListingSkeleton({ description = false, subcategories = false }: Props) {
  return (
    <main className={`page-width ${page.page} ${styles.loading}`} aria-busy="true">
      <p className="visually-hidden">Učitavanje proizvoda…</p>

      <span className={`skeleton ${styles.title}`} />
      {description && <span className={`skeleton ${styles.description}`} />}

      {subcategories && (
        <div className={`${page.subcategories} ${styles.pills} ${styles.subcategoryPills}`}>
          {["4rem", "6rem", "7rem", "5rem"].map((width, index) => (
            <span key={index} className={`skeleton ${styles.pill}`} style={{ width }} />
          ))}
        </div>
      )}

      {/* Filters on the left, sort on the right, then the product count */}
      <div className={page.toolbar}>
        <div className={styles.controls}>
          <div className={styles.pills}>
            {["7rem", "7rem", "16rem"].map((width, index) => (
              <span key={index} className={`skeleton ${styles.pill}`} style={{ width }} />
            ))}
          </div>
          <span className={`skeleton ${styles.pill}`} style={{ width: "11rem" }} />
        </div>
        <span className={`skeleton ${styles.count}`} />
      </div>

      <ProductGridSkeleton />
    </main>
  );
}
