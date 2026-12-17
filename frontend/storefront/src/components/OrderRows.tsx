import Image from "next/image";
import Link from "next/link";

import styles from "@/app/nalog/account.module.css";
import type { components } from "@/lib/api/schema";
import { formatDate, formatPrice } from "@/lib/format";
import { customerOrderHref, statusLabel } from "@/lib/orders";

type OrderSummary = components["schemas"]["OrderList"];

/** A customer's orders, newest first; each row opens the order. */
export function OrderRows({ orders }: { orders: OrderSummary[] }) {
  return (
    <ul className={styles.orders}>
      {orders.map((order) => (
        <li key={order.order_number}>
          <Link href={customerOrderHref(order.order_number)} className={styles.order}>
            <span className={styles.photo}>
              {order.image && <Image src={order.image} alt="" fill sizes="4rem" />}
            </span>
            <span>
              <span className={styles.number}>{order.order_number}</span>
              <span className={styles.status}>{statusLabel(order.status)}</span>
              <span className={`${styles.small} ${styles.block}`}>
                {/* item_count counts pieces (2 of one serum is 2), so "kom.", not "proizvoda" */}
                {formatDate(order.created_at)}, {order.item_count} kom.
              </span>
            </span>
            <span className={styles.total}>{formatPrice(order.grand_total)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
