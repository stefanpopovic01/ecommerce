import { useEffect, useRef, useState, type FormEvent } from "react";

import { useCan } from "../auth/staff";
import { ApiError } from "../lib/api/query";

import { actionErrorMessage, visibleActions, type OrderAction } from "./actions";
import type { OrderDetail } from "./details";
import styles from "./OrderActions.module.css";
import { useOrderAction } from "./queries";

export type ActionResult = { text: string; failed: boolean };

/**
 * The order's buttons: those the API says make sense now (`allowed_actions`) and this
 * staff member's role allows. Each opens a dialog that says what will happen first.
 */
export function OrderActions({ order, onResult }: { order: OrderDetail; onResult: (result: ActionResult) => void }) {
  const can = useCan();
  const [open, setOpen] = useState<OrderAction | null>(null);
  const actions = visibleActions(order, can);

  return (
    <>
      {actions.map((action) => (
        <button
          key={action.name}
          type="button"
          className={action.primary ? "button button-primary" : action.danger ? "button button-danger" : "button"}
          onClick={() => setOpen(action)}
        >
          {action.button(order)}
        </button>
      ))}
      {open && <ActionDialog action={open} order={order} onClose={() => setOpen(null)} onResult={onResult} />}
    </>
  );
}

function ActionDialog({
  action,
  order,
  onClose,
  onResult,
}: {
  action: OrderAction;
  order: OrderDetail;
  onClose: () => void;
  onResult: (result: ActionResult) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const run = useOrderAction(order.order_number);
  const field = action.field;
  // Correcting a receipt starts from the number already there.
  const [text, setText] = useState(field?.name === "fiscal_receipt_number" ? (order.fiscal_receipt_number ?? "") : "");
  const [restock, setRestock] = useState(true);

  // The browser's own modal: it keeps focus inside, closes on Esc and puts focus back
  // on the button that opened it. Opened once it's on the page.
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    const body: Record<string, string | boolean> = {};
    if (field) body[field.name] = text.trim();
    if (action.restock) body.restock = restock;

    run.mutate(
      { action: action.name, body },
      {
        onSuccess: () => {
          onResult({ text: action.done, failed: false });
          dialog.current?.close();
        },
        onError: (error) => {
          // The order changed under us: this dialog may no longer apply. Close it and say
          // so on the page, which is reloading the order.
          if (error instanceof ApiError && error.status === 409) {
            onResult({ text: actionErrorMessage(error), failed: true });
            dialog.current?.close();
          }
        },
      },
    );
  }

  const fieldId = `action-${action.name}-field`;
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="action-title"
      onClose={onClose}
      // While the request runs, Esc would hide a dialog whose result is still coming.
      onCancel={(event) => run.isPending && event.preventDefault()}
    >
      <form onSubmit={submit} className={styles.form}>
        <h2 id="action-title">{action.title(order)}</h2>
        <p>{action.description(order)}</p>

        {field && (
          <div className={styles.field}>
            <label htmlFor={fieldId} className={styles.label}>
              {field.label}
              {!field.required && <span className={styles.optional}> (nije obavezno)</span>}
            </label>
            {field.multiline ? (
              <textarea
                id={fieldId}
                className={`input ${styles.textarea}`}
                value={text}
                onChange={(event) => setText(event.target.value)}
                required={field.required}
                maxLength={field.maxLength}
                rows={3}
              />
            ) : (
              <input
                id={fieldId}
                className="input"
                value={text}
                onChange={(event) => setText(event.target.value)}
                required={field.required}
                maxLength={field.maxLength}
                autoComplete="off"
              />
            )}
            {field.hint && <span className={styles.hint}>{field.hint}</span>}
          </div>
        )}

        {action.restock && (
          <label className={styles.check}>
            <input type="checkbox" checked={restock} onChange={(event) => setRestock(event.target.checked)} />
            <span>
              Vrati proizvode na stanje
              <span className={styles.hint}>Isključite ako je roba oštećena i ne može se prodati.</span>
            </span>
          </label>
        )}

        {run.isError && (
          <p className="form-error" role="alert">
            {actionErrorMessage(run.error)}
          </p>
        )}

        <div className={styles.buttons}>
          <button type="button" className="button" onClick={() => dialog.current?.close()} disabled={run.isPending}>
            Odustani
          </button>
          <button
            type="submit"
            className={action.danger ? "button button-danger-solid" : "button button-primary"}
            disabled={run.isPending}
          >
            {run.isPending ? "Čuvanje…" : action.confirm(order)}
          </button>
        </div>
      </form>
    </dialog>
  );
}
