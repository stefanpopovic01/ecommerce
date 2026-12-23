import styles from "./blocks.module.css";

/** One block didn't load. The rest of the page keeps working; this one offers a retry. */
export function BlockError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className={styles.error}>
      <p>{message} Proverite vezu i pokušajte ponovo.</p>
      <button type="button" className="button button-small" onClick={onRetry}>
        Pokušaj ponovo
      </button>
    </div>
  );
}
