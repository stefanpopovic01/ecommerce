import { useRef } from "react";

import { Modal } from "../components/Modal";
import modal from "../components/Modal.module.css";
import { formatDateTime } from "../lib/format";

import { REASON_LABELS } from "./labels";
import { useStockHistory, type Variant } from "./queries";
import styles from "./StockHistory.module.css";

/** Every stock change for one variant, newest first: what, how much, what was left, who, why. */
export function StockHistory({ variant, label, onClose }: { variant: Variant; label: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const history = useStockHistory(variant.id);
  const movements = history.data?.pages.flatMap((page) => page.results) ?? [];

  return (
    <Modal ref={dialog} labelledBy="history-title" busy={false} wide onClose={onClose}>
      <div className={modal.form}>
        <h2 id="history-title">Istorija stanja</h2>
        <p className={styles.muted}>
          {label}, šifra {variant.sku}
        </p>

        {history.isPending ? (
          <p className={styles.muted} aria-busy="true">
            Učitavanje…
          </p>
        ) : history.isError ? (
          <div className={styles.error}>
            <p>Istorija trenutno ne može da se učita.</p>
            <button type="button" className="button button-small" onClick={() => void history.refetch()}>
              Pokušaj ponovo
            </button>
          </div>
        ) : movements.length === 0 ? (
          <p className={styles.muted}>Stanje ove varijante još nije menjano.</p>
        ) : (
          <ol className={styles.list}>
            {movements.map((movement) => (
              <li key={movement.id} className={styles.entry}>
                <div className={styles.top}>
                  <strong>{REASON_LABELS[movement.reason]}</strong>
                  <time className={styles.muted} dateTime={movement.created_at}>
                    {formatDateTime(movement.created_at)}
                  </time>
                </div>
                <dl className={styles.numbers}>
                  <Change label="Na polici" change={movement.quantity_change} after={movement.quantity_after} />
                  <Change label="Rezervisano" change={movement.reserved_change ?? 0} after={movement.reserved_after} />
                </dl>
                <p className={styles.muted}>
                  {movement.created_by ?? "Automatski"}
                  {movement.note && `: ${movement.note}`}
                </p>
              </li>
            ))}
          </ol>
        )}

        {history.hasNextPage && (
          <button
            type="button"
            className="button"
            onClick={() => void history.fetchNextPage()}
            disabled={history.isFetchingNextPage}
          >
            {history.isFetchingNextPage ? "Učitavanje…" : "Učitaj starije"}
          </button>
        )}

        <div className={modal.buttons}>
          <button type="button" className="button" onClick={() => dialog.current?.close()}>
            Zatvori
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** "Na polici +10 → 22". A number that didn't change is shown quietly, without the arrow. */
function Change({ label, change, after }: { label: string; change: number; after: number }) {
  return (
    <div className={change === 0 ? styles.unchanged : undefined}>
      <dt>{label}</dt>
      <dd>
        {change !== 0 && (
          <span className={change > 0 ? styles.plus : styles.minus}>
            {change > 0 ? `+${change}` : `−${Math.abs(change)}`} →{" "}
          </span>
        )}
        {after}
      </dd>
    </div>
  );
}
