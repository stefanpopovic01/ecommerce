import listing from "@/components/Listing.module.css";
import { ProductGridSkeleton } from "@/components/ProductGridSkeleton";

import styles from "./page.module.css";

/** Shown the moment a search is sent, until the results are ready: the heading, field and grid's places. */
export default function SearchLoading() {
  return (
    <main className={`page-width ${listing.page}`} aria-busy="true">
      <span className="visually-hidden">Pretraga…</span>
      <span className={`skeleton ${styles.skeletonTitle}`} />
      <span className={`skeleton ${styles.skeletonField}`} />
      <div className={styles.skeletonGrid}>
        <ProductGridSkeleton />
      </div>
    </main>
  );
}
