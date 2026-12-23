import { Link, useLocation, useNavigate } from "react-router";

import type { components } from "../lib/api/schema";
import { formatDateTime, formatMoney } from "../lib/format";

import { PAYMENT_LABELS } from "./labels";
import styles from "./OrdersTable.module.css";
import { StatusBadge } from "./StatusBadge";

type OrderRow = components["schemas"]["StaffOrderList"];

const NEEDS_RECEIPT = ["packed", "shipped", "delivered"];

export function OrdersTable({ orders }: { orders: OrderRow[] }) {
  const navigate = useNavigate();
  // The list's filters ("?status=pending&strana=2") go along to the order page, so its
  // back link returns to the same view.
  const state = { listSearch: useLocation().search };

  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">Broj</th>
          <th scope="col">Datum</th>
          <th scope="col">Kupac</th>
          <th scope="col" className={styles.number}>
            Stavke
          </th>
          <th scope="col" className={styles.number}>
            Ukupno
          </th>
          <th scope="col">Plaćanje</th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        {orders.map((order) => {
          const status = order.status ?? "pending";
          const missingReceipt = NEEDS_RECEIPT.includes(status) && !order.fiscal_receipt_number;
          return (
            // The whole row opens the order for a mouse; the number is the real link,
            // for the keyboard and for "open in a new tab".
            <tr key={order.id} onClick={() => navigate(order.order_number, { state })} className={styles.row}>
              <td className={styles.orderNumber}>
                <Link to={order.order_number} state={state} onClick={(event) => event.stopPropagation()}>
                  {order.order_number}
                </Link>
              </td>
              <td className={styles.date}>{formatDateTime(order.created_at)}</td>
              <td className={styles.customer}>
                {order.customer_name || order.email}
                {order.is_guest && <span className={styles.muted}> (gost)</span>}
              </td>
              <td className={`${styles.number} ${styles.items}`}>{order.item_count}</td>
              <td className={`${styles.number} ${styles.total}`}>{formatMoney(order.grand_total)}</td>
              <td className={styles.payment}>{PAYMENT_LABELS[order.payment_status ?? "unpaid"]}</td>
              <td className={styles.status}>
                <StatusBadge status={status} />
                {missingReceipt && <span className={styles.flag}>Bez računa</span>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Grey rows the height of real ones, while the first page loads. */
export function OrdersTableSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje porudžbina" className={styles.skeleton}>
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <span style={{ width: "6rem" }} />
          <span style={{ width: "8rem" }} />
          <span style={{ width: "10rem" }} />
          <span style={{ width: "5rem", marginLeft: "auto" }} />
        </div>
      ))}
    </div>
  );
}
