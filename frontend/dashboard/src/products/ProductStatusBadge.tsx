import { STATUS_LABELS, type ProductStatus } from "./labels";
import styles from "./ProductStatusBadge.module.css";

export function ProductStatusBadge({ status }: { status: ProductStatus }) {
  return <span className={`${styles.badge} ${styles[status]}`}>{STATUS_LABELS[status]}</span>;
}
