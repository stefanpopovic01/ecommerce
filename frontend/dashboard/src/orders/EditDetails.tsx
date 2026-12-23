import { useRef, useState, type FormEvent, type InputHTMLAttributes } from "react";

import { useCan } from "../auth/staff";
import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";

import { actionErrorMessage } from "./actions";
import { readAddress, sameAddress, type Address, type OrderDetail } from "./details";
import type { ActionResult } from "./OrderActions";
import { useOrderAction } from "./queries";

/**
 * "Izmeni" on the customer panel: the customer called with a new phone number, address or
 * note. The API allows it only before the order is packed (`edit` in allowed_actions);
 * after that the label and the receipt are made.
 */
export function EditDetails({ order, onResult }: { order: OrderDetail; onResult: (result: ActionResult) => void }) {
  const can = useCan();
  const [open, setOpen] = useState(false);

  if (!order.allowed_actions.includes("edit") || !can("orders.manage_orders")) return null;

  return (
    <>
      <button type="button" className="button button-small" onClick={() => setOpen(true)}>
        Izmeni
      </button>
      {open && <EditDialog order={order} onClose={() => setOpen(false)} onResult={onResult} />}
    </>
  );
}

function EditDialog({
  order,
  onClose,
  onResult,
}: {
  order: OrderDetail;
  onClose: () => void;
  onResult: (result: ActionResult) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const run = useOrderAction(order.order_number);
  const shipping = readAddress(order.shipping_address);
  const billing = readAddress(order.billing_address);
  // Pickup orders have only a billing address; for the rest it's usually the same one.
  const [billingSame, setBillingSame] = useState(order.requires_address && sameAddress(shipping, billing));
  const invalid =
    run.error instanceof ApiError && run.error.status === 400 ? invalidFields(run.error.body) : new Set<string>();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const address = (prefix: string, current: Address | null) => ({
      full_name: text(`${prefix}.full_name`),
      line1: text(`${prefix}.line1`),
      line2: text(`${prefix}.line2`),
      postal_code: text(`${prefix}.postal_code`),
      city: text(`${prefix}.city`),
      country: current?.country || "RS", // not editable here: the shop delivers in Serbia
    });

    // Everything is sent; the API changes (and writes in the history) only what differs.
    const body: Record<string, unknown> = { phone: text("phone"), customer_note: text("customer_note") };
    if (order.requires_address) body.shipping_address = address("shipping", shipping);
    body.billing_address = billingSame ? body.shipping_address : address("billing", billing);

    run.mutate(
      { action: "details", body },
      {
        onSuccess: (updated) => {
          const changed = updated.events.length > order.events.length;
          onResult({ text: changed ? "Podaci su sačuvani." : "Ništa nije promenjeno.", failed: false });
          dialog.current?.close();
        },
        onError: (error) => {
          // Packed in the meantime: it can't be changed any more. Close and say so.
          if (error instanceof ApiError && error.status === 409) {
            onResult({ text: actionErrorMessage(error), failed: true });
            dialog.current?.close();
          }
        },
      },
    );
  }

  return (
    <Modal ref={dialog} labelledBy="edit-title" busy={run.isPending} wide onClose={onClose}>
      <form onSubmit={submit} className={styles.form}>
        <h2 id="edit-title">Izmena podataka</h2>
        <p>Promene se upisuju u istoriju porudžbine.</p>

        <Field
          name="phone"
          label="Telefon"
          type="tel"
          autoComplete="off"
          defaultValue={order.phone}
          required
          maxLength={32}
          invalid={invalid.has("phone")}
        />

        {order.requires_address && (
          <AddressFieldset prefix="shipping" legend="Adresa za dostavu" address={shipping} invalid={invalid} />
        )}

        {order.requires_address && (
          <label className={styles.check}>
            <input type="checkbox" checked={billingSame} onChange={(event) => setBillingSame(event.target.checked)} />
            <span>Adresa za račun je ista kao adresa za dostavu</span>
          </label>
        )}
        {!billingSame && (
          <AddressFieldset prefix="billing" legend="Adresa za račun" address={billing} invalid={invalid} />
        )}

        <div className={styles.field}>
          <label htmlFor="edit-customer_note" className={styles.label}>
            Napomena kupca <span className={styles.optional}>(nije obavezno)</span>
          </label>
          <textarea
            id="edit-customer_note"
            name="customer_note"
            className={`input ${styles.textarea}`}
            defaultValue={order.customer_note ?? ""}
            maxLength={500}
            rows={2}
            aria-invalid={invalid.has("customer_note")}
          />
        </div>

        {run.isError && run.error instanceof ApiError && run.error.status === 400 ? (
          <p className="form-error" role="alert">
            {invalid.has("phone")
              ? "Broj telefona nije ispravan. Upišite ga kao 064 123 4567 ili +381 64 123 4567."
              : "Proverite označena polja."}
          </p>
        ) : (
          run.isError && (
            <p className="form-error" role="alert">
              {actionErrorMessage(run.error)}
            </p>
          )
        )}

        <div className={styles.buttons}>
          <button type="button" className="button" onClick={() => dialog.current?.close()} disabled={run.isPending}>
            Odustani
          </button>
          <button type="submit" className="button button-primary" disabled={run.isPending}>
            {run.isPending ? "Čuvanje…" : "Sačuvaj"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AddressFieldset({
  prefix,
  legend,
  address,
  invalid,
}: {
  prefix: "shipping" | "billing";
  legend: string;
  address: Address | null;
  invalid: Set<string>;
}) {
  const field = (name: keyof Address) => ({
    name: `${prefix}.${name}`,
    defaultValue: address?.[name] ?? "",
    invalid: invalid.has(`${prefix}.${name}`),
    maxLength: 256,
  });
  return (
    <fieldset className={styles.fieldset}>
      <legend>{legend}</legend>
      <Field label="Ime i prezime" required {...field("full_name")} />
      <Field label="Ulica i broj" required {...field("line1")} />
      <Field label="Stan, sprat, ulaz" optional {...field("line2")} />
      <div className={styles.pair}>
        <Field label="Poštanski broj" required inputMode="numeric" {...field("postal_code")} maxLength={64} />
        <Field label="Mesto" required {...field("city")} />
      </div>
    </fieldset>
  );
}

function Field({
  name,
  label,
  invalid,
  optional,
  ...input
}: {
  name: string;
  label: string;
  invalid: boolean;
  optional?: boolean;
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = `edit-${name}`;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {optional && <span className={styles.optional}> (nije obavezno)</span>}
      </label>
      <input id={id} name={name} className="input" aria-invalid={invalid} {...input} />
    </div>
  );
}

/**
 * Which fields a 400 named: {"phone": [...], "shipping_address": {"postal_code": [...]}}
 * becomes "phone" and "shipping.postal_code", the names of the inputs above.
 */
function invalidFields(body: unknown) {
  const names = new Set<string>();
  if (typeof body !== "object" || body === null) return names;
  for (const [key, value] of Object.entries(body)) {
    const prefix = key === "shipping_address" ? "shipping" : key === "billing_address" ? "billing" : null;
    if (prefix && typeof value === "object" && value !== null && !Array.isArray(value)) {
      for (const field of Object.keys(value)) names.add(`${prefix}.${field}`);
    } else {
      names.add(key);
    }
  }
  return names;
}
