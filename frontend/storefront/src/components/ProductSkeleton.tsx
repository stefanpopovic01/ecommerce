import showcase from "./ProductShowcase.module.css";
import styles from "./ProductSkeleton.module.css";

/**
 * A product page's outline in grey, for its loading.tsx. It uses ProductShowcase's own
 * columns, so the photo and the text appear exactly where the real ones will.
 */
export function ProductSkeleton() {
  return (
    <main className={`page-width ${styles.page}`} aria-busy="true">
      <p className="visually-hidden">Učitavanje proizvoda…</p>

      <div className={showcase.showcase} aria-hidden="true">
        <div>
          {/* The real photo frame (size, height cap, corners), drawn as a skeleton. */}
          <span className={`skeleton ${showcase.photo}`} />
          <div className={styles.thumbs}>
            <span className={`skeleton ${styles.thumb}`} />
            <span className={`skeleton ${styles.thumb}`} />
          </div>
        </div>

        <div className={showcase.info}>
          <span className={`skeleton ${styles.trail}`} />
          <span className={`skeleton ${styles.name}`} />
          <span className={`skeleton ${styles.price}`} />
          <div className={styles.options}>
            <span className={`skeleton ${styles.option}`} />
            <span className={`skeleton ${styles.option}`} />
          </div>
          <div className={styles.text}>
            <span className={`skeleton ${styles.line}`} />
            <span className={`skeleton ${styles.line}`} />
            <span className={`skeleton ${styles.lineShort}`} />
          </div>
        </div>
      </div>
    </main>
  );
}
