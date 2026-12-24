import { useRef, useState, type FormEvent } from "react";

import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";

import { useSetThreshold, type Variant } from "./queries";

/**
 * When a variant counts as running out: it appears under "Pri kraju" on the home
 * page and is marked "malo" here once this many or fewer can still be sold.
 */
export function ThresholdDialog({
  productId,
  variant,
  label,
  onClose,
  onDone,
}: {
  productId: string;
  variant: Variant;
  /** Which variant, in words ("Zapremina: 30 ml"). */
  label: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const run = useSetThreshold(productId);
  const [value, setValue] = useState(String(variant.low_stock_threshold ?? 5));

  function submit(event: FormEvent) {
    event.preventDefault();
    const threshold = Number(value);
    run.mutate(
      { variantId: variant.id, threshold },
      {
        onSuccess: () => {
          onDone(
            threshold === 0
              ? `Za ${variant.sku} upozorenje stiže tek kad se rasproda.`
              : `Za ${variant.sku} upozorenje stiže kad ostane ${threshold} kom. ili manje.`,
          );
          dialog.current?.close();
        },
      },
    );
  }

  return (
    <Modal ref={dialog} labelledBy="threshold-title" busy={run.isPending} onClose={onClose}>
      <form onSubmit={submit} className={styles.form}>
        <h2 id="threshold-title">Upozorenje za malo zaliha</h2>
        <p>
          {label}, šifra {variant.sku}. Sada dostupno: {variant.available}.
        </p>

        <div className={styles.field}>
          <label htmlFor="threshold-value" className={styles.label}>
            Upozori kad ostane
          </label>
          <input
            id="threshold-value"
            type="number"
            inputMode="numeric"
            className="input"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            min={0}
            max={1_000_000}
            step={1}
            required
            autoFocus
            aria-describedby="threshold-hint"
          />
          <span id="threshold-hint" className={styles.hint}>
            Komada ili manje, od onih koji se još mogu prodati. Varijanta se tada vidi pod „Pri kraju” na početnoj
            stranici. 0: samo kad se rasproda.
          </span>
        </div>

        {run.isError && (
          <p className="form-error" role="alert">
            {run.error instanceof ApiError && run.error.status === 403
              ? "Vaša uloga ne može da menja ovo podešavanje."
              : run.error instanceof ApiError && run.error.status === 400
                ? "Upišite ceo broj, 0 ili više."
                : "Nije sačuvano. Proverite vezu i pokušajte ponovo."}
          </p>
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
