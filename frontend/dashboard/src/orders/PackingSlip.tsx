import { Link, useParams } from "react-router";

import { formatDateTime, formatMoney } from "../lib/format";

import { paymentMethodLabel, readAddress, variantText, type OrderDetail } from "./details";
import styles from "./PackingSlip.module.css";
import { useOrder } from "./queries";

/**
 * The sheet for whoever packs the box: what goes in, where it goes, and what the courier
 * collects. No prices: the fiscal receipt in the box has them. Printed with the browser's
 * own dialog ("Save as PDF" works from there too).
 */
export function PackingSlip() {
  const { orderNumber = "" } = useParams();
  const order = useOrder(orderNumber);

  return (
    <>
      <title>{`Lista za pakovanje ${orderNumber} – Odsjaj panel`}</title>
      {/* On screen only: the way back and the print button. */}
      <div className={styles.toolbar}>
        <Link to=".." relative="path" className={styles.back}>
          ← Porudžbina {orderNumber}
        </Link>
        <button type="button" className="button button-primary" onClick={() => window.print()} disabled={!order.data}>
          Štampaj
        </button>
      </div>

      {order.isPending ? (
        <div className={styles.sheet} aria-busy="true" aria-label="Učitavanje">
          <span className={styles.bone} style={{ width: "40%" }} />
          <span className={styles.bone} style={{ width: "70%" }} />
          <span className={styles.bone} style={{ width: "55%" }} />
        </div>
      ) : order.isError ? (
        <p className="form-error">Porudžbina nije učitana. Vratite se na porudžbinu i pokušajte ponovo.</p>
      ) : (
        <Sheet order={order.data} />
      )}
    </>
  );
}

function Sheet({ order }: { order: OrderDetail }) {
  // Pickup orders have no delivery address: the billing one says who collects it.
  const recipient = readAddress(order.requires_address ? order.shipping_address : order.billing_address);
  const pieces = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const collect = order.payment_method === "cod" && order.payment_status === "unpaid";

  return (
    <article className={styles.sheet}>
      <header className={styles.header}>
        <div>
          <p className={styles.shop}>Odsjaj</p>
          <h1>Lista za pakovanje</h1>
        </div>
        <div className={styles.number}>
          <strong>{order.order_number}</strong>
          <span>Primljena {formatDateTime(order.created_at)}</span>
        </div>
      </header>

      <div className={styles.columns}>
        <section>
          <h2>{order.requires_address ? "Šalje se" : "Preuzima"}</h2>
          {recipient && (
            <address className={styles.lines}>
              <strong>{recipient.full_name}</strong>
              {order.requires_address && (
                <>
                  <span>{recipient.line1}</span>
                  {recipient.line2 && <span>{recipient.line2}</span>}
                  <span>
                    {recipient.postal_code} {recipient.city}
                  </span>
                </>
              )}
              <span>{order.phone}</span>
            </address>
          )}
        </section>
        <section>
          <h2>Dostava i plaćanje</h2>
          <div className={styles.lines}>
            <span>{order.shipping_method_name}</span>
            <span>{paymentMethodLabel(order.payment_method)}</span>
            {/* The one amount on the sheet: what the courier must collect. */}
            {collect ? <strong>Naplatiti: {formatMoney(order.grand_total)}</strong> : <span>Ne naplaćuje se</span>}
            {order.fiscal_receipt_number && <span>Fiskalni račun {order.fiscal_receipt_number}</span>}
          </div>
        </section>
      </div>

      {order.customer_note && (
        <section className={styles.note}>
          <h2>Napomena kupca</h2>
          <p>{order.customer_note}</p>
        </section>
      )}

      <table className={styles.items}>
        <thead>
          <tr>
            <th scope="col" className={styles.tick}>
              <span className={styles.visuallyHidden}>Spakovano</span>
            </th>
            <th scope="col">Proizvod</th>
            <th scope="col">Šifra</th>
            <th scope="col" className={styles.quantity}>
              Kom.
            </th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item) => {
            const variant = variantText(item.variant_attributes);
            return (
              <tr key={item.id}>
                {/* An empty box to tick by hand. */}
                <td className={styles.tick}>
                  <span className={styles.box} />
                </td>
                <td>
                  {item.product_name}
                  {variant && <span className={styles.variant}>{variant}</span>}
                </td>
                <td className={styles.sku}>{item.sku}</td>
                {/* More than one is easy to miss when packing: those stand out. */}
                <td className={item.quantity > 1 ? `${styles.quantity} ${styles.many}` : styles.quantity}>
                  {item.quantity}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>Ukupno komada</td>
            <td className={styles.quantity}>{pieces}</td>
          </tr>
        </tfoot>
      </table>
    </article>
  );
}
