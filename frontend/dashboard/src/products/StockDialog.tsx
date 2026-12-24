import { useRef, useState, type FormEvent } from "react";

import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";

import { useStockAction, type Variant } from "./queries";

export type StockKind = "receive" | "adjust";

/**
 * "Prijem robe" adds what arrived; "Popis" sets the shelf to what was counted. Both are
 * logged in the variant's history with this person's name and the note. The backend locks
 * the stock row while it changes it, so two people receiving at once both get counted.
 */
export function StockDialog({
  productId,
  variant,
  kind,
  label,
  onClose,
  onDone,
}: {
  productId: string;
  variant: Variant;
  kind: StockKind;
  /** Which variant, in words ("Zapremina: 30 ml"). */
  label: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const run = useStockAction(productId);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const receiving = kind === "receive";

  function submit(event: FormEvent) {
    event.preventDefault();
    const amount = Number(quantity);
    run.mutate(
      { variantId: variant.id, kind, quantity: amount, note: note.trim() },
      {
        onSuccess: (updated) => {
          onDone(
            receiving
              ? `Primljeno ${amount} kom. za ${variant.sku}. Na polici je sada ${updated.quantity}.`
              : amount === variant.quantity
                ? `Stanje za ${variant.sku} je već bilo ${amount} kom. Ništa nije promenjeno.`
                : `Stanje za ${variant.sku} je ispravljeno sa ${variant.quantity} na ${amount} kom.`,
          );
          dialog.current?.close();
        },
      },
    );
  }

  return (
    <Modal ref={dialog} labelledBy="stock-title" busy={run.isPending} onClose={onClose}>
      <form onSubmit={submit} className={styles.form}>
        <h2 id="stock-title">{receiving ? "Prijem robe" : "Popis"}</h2>
        <p>
          {label}, šifra {variant.sku}.
          <br />U sistemu: {variant.quantity} na polici, od toga {variant.reserved_quantity} rezervisano.
        </p>

        <div className={styles.field}>
          <label htmlFor="stock-quantity" className={styles.label}>
            {receiving ? "Koliko je stiglo" : "Koliko ima na polici"}
          </label>
          <input
            id="stock-quantity"
            type="number"
            inputMode="numeric"
            className="input"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            // Received: at least one. Counted: not below what's promised to customers.
            min={receiving ? 1 : variant.reserved_quantity}
            step={1}
            required
            autoFocus
            aria-invalid={run.isError && !receiving ? true : undefined}
          />
          <span className={styles.hint}>
            {receiving
              ? "Dodaje se na ono što je već na polici."
              : `Upišite tačan broj koji ste prebrojali. Ne može biti manje od rezervisanog (${variant.reserved_quantity}).`}
          </span>
        </div>

        <div className={styles.field}>
          <label htmlFor="stock-note" className={styles.label}>
            Napomena<span className={styles.optional}> (nije obavezno)</span>
          </label>
          <input
            id="stock-note"
            className="input"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            placeholder={receiving ? "npr. faktura 1234" : "npr. godišnji popis"}
            autoComplete="off"
          />
        </div>

        {run.isError && (
          <p className="form-error" role="alert">
            {errorMessage(run.error, variant)}
          </p>
        )}

        <div className={styles.buttons}>
          <button type="button" className="button" onClick={() => dialog.current?.close()} disabled={run.isPending}>
            Odustani
          </button>
          <button type="submit" className="button button-primary" disabled={run.isPending}>
            {run.isPending ? "Čuvanje…" : receiving ? "Dodaj na stanje" : "Sačuvaj stanje"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function errorMessage(error: Error, variant: Variant) {
  if (error instanceof ApiError && error.status === 400) {
    // The only 400 a count gets: below what's reserved. The product reloads after it
    // (useStockAction), so `variant` and this number are the current ones.
    return `Na polici ne može biti manje od rezervisanog (${variant.reserved_quantity} kom.).`;
  }
  if (error instanceof ApiError && error.status === 403) return "Vaša uloga ne može da menja stanje.";
  return "Nije sačuvano. Proverite vezu i pokušajte ponovo.";
}
