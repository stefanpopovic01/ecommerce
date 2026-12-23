import { useState, type FormEvent } from "react";

import { useCan } from "../auth/staff";

import { actionErrorMessage } from "./actions";
import type { OrderDetail } from "./details";
import styles from "./NoteForm.module.css";
import { useOrderAction } from "./queries";

/**
 * An internal note on the order's history ("called, she'll pick it up on Friday").
 * Customers never see it. Staff who manage orders can add one at any status.
 */
export function NoteForm({ order }: { order: OrderDetail }) {
  const can = useCan();
  const run = useOrderAction(order.order_number);
  const [text, setText] = useState("");

  if (!order.allowed_actions.includes("note") || !can("orders.manage_orders")) return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    // Emptied only once it's saved: if saving fails, the text is still there to try again.
    run.mutate({ action: "note", body: { note: text.trim() } }, { onSuccess: () => setText("") });
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      <label htmlFor="order-note" className={styles.label}>
        Interna napomena
      </label>
      <textarea
        id="order-note"
        className={`input ${styles.textarea}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        required
        maxLength={1000}
        rows={2}
        aria-describedby="order-note-hint"
      />
      <div className={styles.footer}>
        <span id="order-note-hint" className={styles.hint}>
          Vide je samo zaposleni.
        </span>
        <button type="submit" className="button" disabled={run.isPending || !text.trim()}>
          {run.isPending ? "Čuvanje…" : "Dodaj napomenu"}
        </button>
      </div>
      {run.isError && (
        <p className="form-error" role="alert">
          {actionErrorMessage(run.error)}
        </p>
      )}
    </form>
  );
}
