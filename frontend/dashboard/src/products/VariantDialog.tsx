import { useRef, useState, type FormEvent } from "react";

import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";

import { useSaveVariant, type NewVariant, type Variant, type VariantChanges } from "./queries";
import { VariantFields } from "./VariantFields";
import {
  checkVariant,
  hasProblems,
  NO_PROBLEMS,
  startingStock,
  variantErrorMessages,
  variantToApi,
  variantValues,
} from "./variantValues";

/**
 * "Dodaj varijantu" (variant is null) or "Izmeni" on a variant. Stock isn't here: after
 * the variant exists it changes only through Prijem robe and Popis, so it's logged. A new
 * variant can start with stock, if this person may change stock (canSetStock).
 */
export function VariantDialog({
  productId,
  variant,
  canSetStock,
  onClose,
  onDone,
}: {
  productId: string;
  variant: Variant | null;
  canSetStock: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const save = useSaveVariant(productId);
  const [initial] = useState(() => variantValues(variant));
  const [values, setValues] = useState(initial);
  const [checked, setChecked] = useState(NO_PROBLEMS);
  const adding = variant === null;
  const fromApi =
    save.error instanceof ApiError && save.error.status === 400 ? variantErrorMessages(save.error.body) : {};

  function submit(event: FormEvent) {
    event.preventDefault();
    const problems = checkVariant(values);
    setChecked(problems);
    if (hasProblems(problems)) return;

    const fields = variantToApi(values);
    const finish = (message: string) => {
      onDone(message);
      dialog.current?.close();
    };

    if (adding) {
      const stock = startingStock(values, canSetStock);
      const changes: NewVariant = { ...fields, stock };
      save.mutate(
        { kind: "add", changes },
        {
          onSuccess: (created) =>
            finish(
              stock > 0
                ? `Varijanta ${created.sku} je dodata, sa ${stock} kom. na stanju.`
                : `Varijanta ${created.sku} je dodata.`,
            ),
        },
      );
      return;
    }

    // Only what changed, so a field someone else changed meanwhile keeps their value.
    const before: Record<string, unknown> = variantToApi(initial);
    const changes = Object.fromEntries(
      Object.entries(fields).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(before[field])),
    ) as VariantChanges;
    if (Object.keys(changes).length === 0) {
      finish("Ništa nije promenjeno.");
      return;
    }
    save.mutate(
      { kind: "edit", variantId: variant.id, changes },
      { onSuccess: (updated) => finish(`Varijanta ${updated.sku} je sačuvana.`) },
    );
  }

  return (
    <Modal ref={dialog} labelledBy="variant-title" busy={save.isPending} wide onClose={onClose}>
      <form onSubmit={submit} className={styles.form}>
        <h2 id="variant-title">{adding ? "Nova varijanta" : `Izmena varijante ${variant.sku}`}</h2>

        <VariantFields
          idPrefix="variant"
          values={values}
          onChange={(changed) => {
            setValues(changed);
            // The price rule shows as soon as it's fixed or broken, not only on Save.
            setChecked((old) => ({ ...old, fields: checkVariant(changed).fields }));
          }}
          problems={{ fields: { ...fromApi, ...checked.fields }, rows: checked.rows }}
          isNew={adding}
          canSetStock={canSetStock}
        />

        {save.isError && (
          <p className="form-error" role="alert">
            {formErrorMessage(save.error)}
          </p>
        )}

        <div className={styles.buttons}>
          <button type="button" className="button" onClick={() => dialog.current?.close()} disabled={save.isPending}>
            Odustani
          </button>
          <button type="submit" className="button button-primary" disabled={save.isPending}>
            {save.isPending ? "Čuvanje…" : adding ? "Dodaj varijantu" : "Sačuvaj"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function formErrorMessage(error: Error) {
  if (error instanceof ApiError) {
    if (error.status === 400) return "Nije sačuvano. Proverite označena polja.";
    if (error.status === 403) return "Vaša uloga ne može da menja varijante.";
    if (error.status === 404) return "Ova varijanta više ne postoji. Osvežite stranicu.";
  }
  return "Nije sačuvano. Proverite vezu i pokušajte ponovo.";
}
