import { useRef, useState } from "react";

import { useCan } from "../auth/staff";
import list from "../components/ListPage.module.css";
import { Modal } from "../components/Modal";
import modalStyles from "../components/Modal.module.css";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import { moved } from "../lib/order";
import { useMoveFocus } from "../lib/useMoveFocus";
import productStyles from "../products/ProductPage.module.css";

import { daysText, freeOverText, priceText } from "./labels";
import { MethodDialog } from "./MethodDialog";
import { useReorderShippingMethods, useShippingMethods, useUpdateShippingMethod, type ShippingMethod } from "./queries";
import styles from "./Shipping.module.css";

type Step = -1 | 1;
/** Which dialog is open: a new method, editing one, or confirming that the last active one goes off. */
type Dialog = { kind: "new" } | { kind: "edit"; method: ShippingMethod } | { kind: "last-off"; method: ShippingMethod };

/**
 * Dostava: the ways a customer can get an order, in the order checkout lists them.
 * No delete: old orders point at their method, so a method that's no longer offered is switched off.
 */
export function ShippingPage() {
  const can = useCan();
  const methods = useShippingMethods();
  const reorder = useReorderShippingMethods();
  const toggle = useUpdateShippingMethod();
  const focusMoved = useMoveFocus(methods.data);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [message, setMessage] = useState("");

  const all = methods.data ?? [];
  const activeCount = all.filter((method) => method.is_active).length;
  const canChange = can("shipping.change_shippingmethod");
  const actionError = reorder.error ?? toggle.error;

  function move(method: ShippingMethod, step: Step) {
    setMessage("");
    const ids = moved(
      all.map((item) => item.id),
      method.id,
      step,
    );
    reorder.mutate(ids, {
      onSuccess: () => {
        focusMoved(method.id, step);
        setMessage(`„${method.name}” je pomerena ${step < 0 ? "gore" : "dole"}.`);
      },
    });
  }

  function switchOnOff(method: ShippingMethod) {
    setMessage("");
    toggle.mutate(
      { id: method.id, changes: { is_active: !method.is_active } },
      {
        onSuccess: (saved) =>
          setMessage(saved.is_active ? `„${saved.name}” je uključena.` : `„${saved.name}” je isključena.`),
      },
    );
  }

  /** Switching off the last active method would stop every order: ask first. */
  function askOrSwitch(method: ShippingMethod) {
    if (method.is_active && activeCount === 1) setDialog({ kind: "last-off", method });
    else switchOnOff(method);
  }

  return (
    <>
      <PageHeader title="Dostava">
        {can("shipping.add_shippingmethod") && (
          <button type="button" className="button button-primary" onClick={() => setDialog({ kind: "new" })}>
            Nova metoda
          </button>
        )}
      </PageHeader>
      <p className={styles.note}>
        Kupci biraju jednu od uključenih metoda u korpi, ovim redom. Metoda se ne briše jer je stare porudžbine pominju:
        kada je više ne nudite, isključite je.
      </p>

      {methods.data && activeCount === 0 && (
        <p className={styles.alarm} role="alert">
          {all.length === 0
            ? "Još nema nijedne metode dostave, pa kupci ne mogu da završe porudžbinu. Dodajte bar jednu."
            : "Nijedna metoda dostave nije uključena, pa kupci ne mogu da završe porudžbinu. Uključite bar jednu."}
        </p>
      )}

      {/* Always on the page, so screen readers announce the text when it appears. */}
      <p role="status" className={message ? productStyles.result : undefined}>
        {message}
      </p>
      {actionError && (
        <p className={`form-error ${styles.inlineError}`} role="alert">
          {actionError instanceof ApiError && actionError.status === 403
            ? "Vaša uloga ne dozvoljava ovu radnju."
            : actionError === reorder.error && actionError instanceof ApiError && actionError.status === 400
              ? "Neko je u međuvremenu dodao metodu. Lista je osvežena, pokušajte ponovo."
              : "Nije sačuvano. Proverite vezu i pokušajte ponovo."}
        </p>
      )}

      {methods.isPending ? (
        <ListSkeleton />
      ) : methods.isError ? (
        <div className={list.empty} role="alert">
          <p>Metode dostave trenutno ne mogu da se učitaju.</p>
          <button type="button" className="button" onClick={() => void methods.refetch()}>
            Pokušaj ponovo
          </button>
        </div>
      ) : all.length === 0 ? null : (
        <ul className={styles.list}>
          {all.map((method, index) => {
            const days = daysText(method);
            const freeOver = freeOverText(method);
            return (
              <li key={method.id} className={`${styles.row} ${method.is_active ? "" : styles.off}`}>
                <div className={styles.main}>
                  <span className={styles.name}>
                    {method.name}
                    {!method.is_active && <span className={styles.mark}>Isključena</span>}
                  </span>
                  {method.description && <span className={styles.muted}>{method.description}</span>}
                  <span className={styles.facts}>
                    {[days, method.requires_address ? "" : "Bez adrese, lično preuzimanje"]
                      .filter(Boolean)
                      .join(", ") || null}
                  </span>
                </div>

                <div className={styles.price}>
                  {priceText(method)}
                  {freeOver && <span className={styles.muted}>{freeOver}</span>}
                </div>

                {canChange && (
                  <div className={styles.actions}>
                    {all.length > 1 && (
                      <span className={styles.moves}>
                        <button
                          type="button"
                          className="button button-small"
                          data-move={`${method.id}:-1`}
                          aria-label={`Pomeri „${method.name}” gore`}
                          disabled={index === 0 || reorder.isPending}
                          onClick={() => move(method, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="button button-small"
                          data-move={`${method.id}:1`}
                          aria-label={`Pomeri „${method.name}” dole`}
                          disabled={index === all.length - 1 || reorder.isPending}
                          onClick={() => move(method, 1)}
                        >
                          ↓
                        </button>
                      </span>
                    )}
                    <button
                      type="button"
                      className="button button-small"
                      aria-label={`Izmeni „${method.name}”`}
                      onClick={() => setDialog({ kind: "edit", method })}
                    >
                      Izmeni
                    </button>
                    <button
                      type="button"
                      className="button button-small"
                      aria-label={`${method.is_active ? "Isključi" : "Uključi"} „${method.name}”`}
                      disabled={toggle.isPending}
                      onClick={() => askOrSwitch(method)}
                    >
                      {method.is_active ? "Isključi" : "Uključi"}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {dialog?.kind === "new" && (
        <MethodDialog method={null} methods={all} onClose={() => setDialog(null)} onDone={setMessage} />
      )}
      {dialog?.kind === "edit" && (
        <MethodDialog method={dialog.method} methods={all} onClose={() => setDialog(null)} onDone={setMessage} />
      )}
      {dialog?.kind === "last-off" && (
        <LastOffDialog
          method={dialog.method}
          onClose={() => setDialog(null)}
          onConfirm={() => switchOnOff(dialog.method)}
        />
      )}
    </>
  );
}

function LastOffDialog({
  method,
  onClose,
  onConfirm,
}: {
  method: ShippingMethod;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Modal ref={dialog} labelledBy="last-off-title" busy={false} onClose={onClose}>
      <div className={modalStyles.form}>
        <h2 id="last-off-title">Isključiti „{method.name}”?</h2>
        <p>
          To je jedina uključena metoda dostave. Bez nje kupci ne mogu da završe porudžbinu dok ne uključite neku drugu.
        </p>
        <div className={modalStyles.buttons}>
          <button type="button" className="button" onClick={() => dialog.current?.close()} autoFocus>
            Odustani
          </button>
          <button
            type="button"
            className="button button-danger-solid"
            onClick={() => {
              onConfirm();
              dialog.current?.close();
            }}
          >
            Isključi
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** The list's shape while it loads. */
function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje metoda dostave" className={styles.skeleton}>
      {Array.from({ length: 2 }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <span style={{ width: "12rem" }} />
          <span style={{ width: "5rem", marginLeft: "auto" }} />
        </div>
      ))}
    </div>
  );
}
