import { ProductGridSkeleton } from "@/components/ProductGridSkeleton";

import styles from "./loading.module.css";
import page from "./page.module.css";

/**
 * Shown the moment a category link is clicked, until the server has the page ready: the
 * page's outline in grey, with the header and footer staying in place around it. It uses
 * the page's own spacing classes, so each shape sits where the real thing will appear.
 * Next.js shows this file by itself; nothing links to it.
 */
export default function CategoryLoading() {
  return (
    <main className={`page-width ${page.page} ${styles.loading}`} aria-busy="true">
      <p className="visually-hidden">Učitavanje proizvoda…</p>

      <span className={`skeleton ${styles.title}`} />

      {/* Subcategory pills */}
      <div className={`${page.subcategories} ${styles.pills} ${styles.subcategoryPills}`}>
        {["4rem", "6rem", "7rem", "5rem"].map((width, index) => (
          <span key={index} className={`skeleton ${styles.pill}`} style={{ width }} />
        ))}
      </div>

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
