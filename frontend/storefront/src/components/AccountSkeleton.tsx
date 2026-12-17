import styles from "@/app/nalog/account.module.css";

/** While we find out who is logged in, or while a guest is being sent to the login page. */
export function AccountSkeleton() {
  return (
    <div aria-busy="true">
      <span className="visually-hidden">Učitavanje…</span>
      <span className={`skeleton ${styles.skeletonTitle}`} />
      <span className={`skeleton ${styles.skeletonBlock}`} />
    </div>
  );
}
