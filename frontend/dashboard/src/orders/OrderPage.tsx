import { useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router";

import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import { formatDateTime, formatMoney } from "../lib/format";
import { thumbnailUrl } from "../lib/image";

import {
  courierLabel,
  eventAuthor,
  eventNote,
  eventTitle,
  paymentMethodLabel,
  paymentRecordStatusLabel,
  readAddress,
  sameAddress,
  shipmentStatusLabel,
  variantText,
  type Address,
  type OrderDetail,
} from "./details";
import { PAYMENT_LABELS } from "./labels";
import { EditDetails } from "./EditDetails";
import { NoteForm } from "./NoteForm";
import { OrderActions, type ActionResult } from "./OrderActions";
import styles from "./OrderPage.module.css";
import { useOrder } from "./queries";
import { StatusBadge } from "./StatusBadge";

const THUMBNAIL_SIZE = 48;

/** One order: what was bought, by whom, where it goes, what happened to it, and what to do next. */
export function OrderPage() {
  const { orderNumber = "" } = useParams();
  const order = useOrder(orderNumber);

  return (
    <>
      <BackLink />
      {order.isPending ? (
        <OrderSkeleton orderNumber={orderNumber} />
      ) : order.isError ? (
        <OrderError orderNumber={orderNumber} error={order.error} onRetry={() => void order.refetch()} />
      ) : (
        // key: a message from one order's action doesn't carry over to the next order.
        <OrderDetails key={orderNumber} order={order.data} />
      )}
    </>
  );
}

/** Back to the list, with the filters it had (the list passes them along; see OrdersTable). */
function BackLink() {
  const state: unknown = useLocation().state;
  const listSearch =
    typeof state === "object" && state !== null && "listSearch" in state && typeof state.listSearch === "string"
      ? state.listSearch
      : "";
  return (
    <Link to={{ pathname: "..", search: listSearch }} className={styles.back}>
      ← Porudžbine
    </Link>
  );
}

function OrderDetails({ order }: { order: OrderDetail }) {
  const shipping = readAddress(order.shipping_address);
  const billing = readAddress(order.billing_address);
  const [result, setResult] = useState<ActionResult | null>(null);

  return (
    <>
      <PageHeader title={`Porudžbina ${order.order_number}`}>
        <OrderActions order={order} onResult={setResult} />
        <Link to="stampa" className="button">
          Lista za pakovanje
        </Link>
      </PageHeader>
      <p className={styles.summary}>
        <StatusBadge status={order.status ?? "pending"} />
        <span>Primljena {formatDateTime(order.created_at)}</span>
        <span>{PAYMENT_LABELS[order.payment_status ?? "unpaid"]}</span>
      </p>
      {/* Always on the page, so screen readers announce the text when it appears. */}
      <p role="status" className={result ? (result.failed ? styles.resultFailed : styles.result) : undefined}>
        {result?.text}
      </p>

      {order.customer_note && (
        <aside className={styles.note}>
          <h2>Napomena kupca</h2>
          <p>{order.customer_note}</p>
        </aside>
      )}

      <div className={styles.layout}>
        <div className={styles.main}>
          <Panel title="Stavke">
            <Items order={order} />
            <Totals order={order} />
          </Panel>
          <Panel title="Istorija">
            <NoteForm order={order} />
            <History order={order} />
          </Panel>
        </div>

        <div className={styles.side}>
          <Panel title="Kupac" action={<EditDetails order={order} onResult={setResult} />}>
            <Customer order={order} />
          </Panel>
          {order.requires_address && (
            <Panel title="Adresa za dostavu">
              <AddressLines address={shipping} />
            </Panel>
          )}
          {/* The billing address is shown only when it differs, which is rare. */}
          {billing && !sameAddress(billing, shipping) && (
            <Panel title="Adresa za račun">
              <AddressLines address={billing} />
            </Panel>
          )}
          <Panel title="Dostava">
            <Delivery order={order} />
          </Panel>
          <Panel title="Plaćanje">
            <Payment order={order} />
          </Panel>
        </div>
      </div>
    </>
  );
}

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Items({ order }: { order: OrderDetail }) {
  return (
    <ul className={styles.items}>
      {order.items.map((item) => {
        const variant = variantText(item.variant_attributes);
        const photo = thumbnailUrl(item.image, THUMBNAIL_SIZE);
        return (
          <li key={item.id} className={styles.item}>
            {photo ? (
              <img src={photo} alt="" width={THUMBNAIL_SIZE} height={THUMBNAIL_SIZE} className={styles.thumb} />
            ) : (
              <span className={styles.thumb} />
            )}
            <div className={styles.itemName}>
              <strong>{item.product_name}</strong>
              <span className={styles.muted}>
                {variant && `${variant}, `}šifra {item.sku}
              </span>
            </div>
            <span className={styles.itemQuantity}>
              {item.quantity} × {formatMoney(item.unit_price)}
            </span>
            <span className={styles.itemTotal}>{formatMoney(item.line_total)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Totals({ order }: { order: OrderDetail }) {
  const discount = Number(order.discount_total ?? 0);
  return (
    <dl className={styles.totals}>
      <dt>Međuzbir</dt>
      <dd>{formatMoney(order.subtotal)}</dd>
      {discount > 0 && (
        <>
          <dt>Popust{order.discount_code && ` (${order.discount_code})`}</dt>
          <dd>−{formatMoney(order.discount_total ?? "0")}</dd>
        </>
      )}
      <dt>Dostava</dt>
      <dd>{formatMoney(order.shipping_total ?? "0")}</dd>
      <dt className={styles.grandTotal}>Ukupno</dt>
      <dd className={styles.grandTotal}>{formatMoney(order.grand_total)}</dd>
      <dt className={styles.muted}>U tome PDV {Number(order.tax_rate)}%</dt>
      <dd className={styles.muted}>{formatMoney(order.tax_total)}</dd>
    </dl>
  );
}

function History({ order }: { order: OrderDetail }) {
  // Newest first: the latest change is what staff usually look for.
  const events = [...order.events].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <ol className={styles.history}>
      {events.map((event) => {
        const note = eventNote(event);
        return (
          <li key={event.id}>
            <strong>{eventTitle(event)}</strong>
            {note && <p>{note}</p>}
            <span className={styles.muted}>
              {formatDateTime(event.created_at)}, {eventAuthor(event)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Customer({ order }: { order: OrderDetail }) {
  const name = readAddress(order.shipping_address)?.full_name ?? readAddress(order.billing_address)?.full_name;
  return (
    <div className={styles.lines}>
      {name && <strong>{name}</strong>}
      <a href={`mailto:${order.email}`}>{order.email}</a>
      <a href={`tel:${order.phone}`}>{order.phone}</a>
      <span className={styles.muted}>{order.customer_account ? "Ima nalog" : "Kupovina bez naloga"}</span>
    </div>
  );
}

function AddressLines({ address }: { address: Address | null }) {
  if (!address) return <p className={styles.muted}>Nema adrese.</p>;
  return (
    <address className={styles.lines}>
      <span>{address.full_name}</span>
      <span>{address.line1}</span>
      {address.line2 && <span>{address.line2}</span>}
      <span>
        {address.postal_code} {address.city}
      </span>
    </address>
  );
}

function Delivery({ order }: { order: OrderDetail }) {
  return (
    <div className={styles.lines}>
      <span>{order.shipping_method_name}</span>
      {order.shipments.length === 0 ? (
        <span className={styles.muted}>Još nije poslato.</span>
      ) : (
        order.shipments.map((shipment) => (
          <div key={shipment.id} className={styles.record}>
            <span>
              {courierLabel(shipment.courier)}: <strong>{shipment.tracking_number || "bez broja"}</strong>
            </span>
            <span className={styles.muted}>
              {shipmentStatusLabel(shipment.status)}
              {shipment.shipped_at && `, poslato ${formatDateTime(shipment.shipped_at)}`}
            </span>
          </div>
        ))
      )}
    </div>
  );
}

function Payment({ order }: { order: OrderDetail }) {
  return (
    <div className={styles.lines}>
      <span>
        {paymentMethodLabel(order.payment_method)}, {PAYMENT_LABELS[order.payment_status ?? "unpaid"].toLowerCase()}
      </span>
      {order.payments.map((payment) => (
        <div key={payment.id} className={styles.record}>
          <span>
            {formatMoney(payment.amount)}, {paymentRecordStatusLabel(payment.status).toLowerCase()}
          </span>
          <span className={styles.muted}>{formatDateTime(payment.updated_at)}</span>
        </div>
      ))}
      <span className={styles.muted}>
        {order.fiscal_receipt_number
          ? `Fiskalni račun ${order.fiscal_receipt_number}`
          : "Fiskalni račun još nije upisan."}
      </span>
    </div>
  );
}

function OrderError({ orderNumber, error, onRetry }: { orderNumber: string; error: Error; onRetry: () => void }) {
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <>
      <PageHeader title={`Porudžbina ${orderNumber}`} />
      <div className={styles.error}>
        {missing ? (
          <p>Porudžbina sa ovim brojem ne postoji. Proverite broj ili je potražite u listi.</p>
        ) : (
          <>
            <p>Porudžbina nije učitana. Proverite vezu i pokušajte ponovo.</p>
            <button type="button" className="button" onClick={onRetry}>
              Pokušaj ponovo
            </button>
          </>
        )}
      </div>
    </>
  );
}

/** The page's shape while it loads, so nothing jumps when the order arrives. */
function OrderSkeleton({ orderNumber }: { orderNumber: string }) {
  return (
    <div aria-busy="true" aria-label="Učitavanje porudžbine">
      <PageHeader title={`Porudžbina ${orderNumber}`} />
      <p className={styles.summary}>
        <span className={styles.bone} style={{ width: "14rem" }} />
      </p>
      <div className={styles.layout}>
        <div className={styles.main}>
          <section className={styles.panel}>
            {[1, 2].map((row) => (
              <div key={row} className={styles.item}>
                <span className={styles.thumb} />
                <span className={styles.bone} style={{ width: "60%" }} />
              </div>
            ))}
          </section>
        </div>
        <div className={styles.side}>
          <section className={styles.panel}>
            <span className={styles.bone} style={{ width: "80%" }} />
            <span className={styles.bone} style={{ width: "60%" }} />
          </section>
        </div>
      </div>
    </div>
  );
}
