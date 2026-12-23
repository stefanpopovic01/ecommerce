import { Link } from "react-router";

import { useOrderSummary } from "../orders/queries";
import { BlockError } from "./BlockError";

import blocks from "./blocks.module.css";
import styles from "./TodoList.module.css";

// What's waiting for someone, in the order the work happens. Each row opens the order
// list already filtered (the same address the list's own tabs use).
const ROWS = [
  { key: "pending", label: "Nove, čekaju potvrdu", search: "?status=pending" },
  { key: "confirmed", label: "Potvrđene, za pakovanje", search: "?status=confirmed" },
  { key: "packed", label: "Spakovane, za slanje", search: "?status=packed" },
  { key: "missing_receipt", label: "Bez fiskalnog računa", search: "?bez_racuna=1" },
] as const;

export function TodoList() {
  const summary = useOrderSummary();

  return (
    <section className={blocks.panel} aria-labelledby="todo-heading">
      <h2 id="todo-heading">Na redu</h2>
      {summary.isPending ? (
        <ul className={styles.list} aria-busy="true" aria-label="Učitavanje">
          {ROWS.map((row) => (
            <li key={row.key} className={styles.row}>
              <span className={blocks.bone} style={{ width: "10rem" }} />
            </li>
          ))}
        </ul>
      ) : summary.isError ? (
        <BlockError message="Brojevi porudžbina trenutno nisu učitani." onRetry={() => void summary.refetch()} />
      ) : (
        <ul className={styles.list}>
          {ROWS.map((row) => {
            const count =
              row.key === "missing_receipt" ? summary.data.missing_receipt : summary.data.by_status[row.key];
            return (
              <li key={row.key}>
                {/* A row at zero stays, greyed out, so the list doesn't change shape. */}
                <Link to={`/porudzbine${row.search}`} className={count > 0 ? styles.row : styles.rowEmpty}>
                  <span>{row.label}</span>
                  <span className={styles.count}>{count}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
