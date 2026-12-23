import styles from "./PanelSkeleton.module.css";

/**
 * The panel's outline while /api/staff/me/ answers: the sidebar and a page in grey
 * bars, so the real panel appears in the same places instead of jumping in.
 */
export function PanelSkeleton() {
  return (
    <div className={styles.shell} aria-busy="true" aria-label="Učitavanje">
      <div className={styles.sidebar}>
        <span className={styles.bar} style={{ width: "60%", height: "1.25rem", marginBottom: "1.5rem" }} />
        {[70, 55, 65, 50, 60, 45].map((width, index) => (
          <span key={index} className={styles.bar} style={{ width: `${width}%` }} />
        ))}
      </div>
      <div className={styles.main}>
        <div className={styles.content}>
          <span className={styles.bar} style={{ width: "14rem", height: "1.75rem", marginBottom: "2rem" }} />
          {[90, 75, 85, 60].map((width, index) => (
            <span key={index} className={styles.bar} style={{ width: `${width}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}
