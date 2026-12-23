import { STATUS_LABELS, type OrderStatus } from "./labels";
import styles from "./StatusBadge.module.css";

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`${styles.badge} ${styles[status]}`}>{STATUS_LABELS[status]}</span>;
}
