import { STATUS_LABELS, type CodeStatus } from "./codes";
import styles from "./Discounts.module.css";

export function CodeStatusBadge({ status }: { status: CodeStatus }) {
  return <span className={`${styles.badge} ${styles[status]}`}>{STATUS_LABELS[status]}</span>;
}
