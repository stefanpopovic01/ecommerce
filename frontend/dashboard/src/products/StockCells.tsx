import styles from "./ProductPage.module.css";
import type { Variant } from "./queries";

/** The sellable number, flagged when it's at or under the threshold where staff should reorder. */
export function Available({ variant }: { variant: Variant }) {
  if (variant.available <= 0) return <span className={styles.soldOut}>Rasprodato</span>;
  const low = variant.low_stock_threshold !== null && variant.available <= variant.low_stock_threshold;
  return (
    <span className={low ? styles.low : undefined}>
      {variant.available}
      {low && <span className={styles.lowLabel}> malo</span>}
    </span>
  );
}

/** "upozorenje na 5" under the number: a button for the warehouse, plain text for the rest. */
export function Threshold({ variant, onEdit }: { variant: Variant; onEdit?: () => void }) {
  if (variant.low_stock_threshold === null) return null;
  const text =
    variant.low_stock_threshold === 0 ? "upozorenje kad nestane" : `upozorenje na ${variant.low_stock_threshold}`;
  if (!onEdit) return <span className={styles.threshold}>{text}</span>;
  return (
    <button
      type="button"
      className={`${styles.threshold} ${styles.thresholdButton}`}
      aria-label={`Promeni upozorenje za ${variant.sku} (sada ${variant.low_stock_threshold})`}
      onClick={onEdit}
    >
      {text}
    </button>
  );
}
