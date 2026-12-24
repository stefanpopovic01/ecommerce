import { useRef, useState, type FormEvent, type ReactNode } from "react";

import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";

import { AttributesEditor } from "./AttributesEditor";
import { attributeRows, attributesToApi, checkAttributes, type AttributeRow } from "./productValues";
import { useSaveVariant, type NewVariant, type Variant, type VariantChanges } from "./queries";

type Values = {
  attributes: AttributeRow[];
  sku: string;
  price: string;
  compareAt: string; // "" = not on sale
  weight: string; // "" = not entered
  isActive: boolean;
  stock: string; // only when adding
};

function startingValues(variant: Variant | null): Values {
  return {
    attributes: attributeRows(variant?.attributes),
    sku: variant?.sku ?? "",
    price: variant?.price ?? "",
    compareAt: variant?.compare_at_price ?? "",
    weight: variant?.weight_grams?.toString() ?? "",
    isActive: variant?.is_active ?? true,
    stock: "0",
  };
}

/** The fields as the API takes them (stock apart: only a new variant has it). */
function toApi(values: Values) {
  return {
    sku: values.sku.trim(),
    price: values.price.trim(),
    compare_at_price: values.compareAt.trim() || null,
    attributes: attributesToApi(values.attributes),
    weight_grams: values.weight.trim() === "" ? null : Number(values.weight),
    is_active: values.isActive,
  };
}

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
  const [initial] = useState(() => startingValues(variant));
  const [values, setValues] = useState(initial);
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const adding = variant === null;
  const fromApi = fieldErrors(save.error);
  // Checked here too, so the mistake shows before sending (the API checks it as well).
  const compareTooLow =
    values.compareAt.trim() !== "" && values.price.trim() !== "" && Number(values.compareAt) <= Number(values.price);

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((old) => ({ ...old, [key]: value }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const errors = checkAttributes(values.attributes);
    setRowErrors(errors);
    if (Object.keys(errors).length > 0 || compareTooLow) return;

    const fields = toApi(values);
    const finish = (message: string) => {
      onDone(message);
      dialog.current?.close();
    };

    if (adding) {
      const stock = canSetStock ? Number(values.stock || 0) : 0;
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
    const before: Record<string, unknown> = toApi(initial);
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

        <fieldset className={styles.fieldset}>
          <legend>Po čemu se razlikuje</legend>
          <span className={styles.hint}>
            Na primer „Zapremina: 30 ml”. Kupac bira varijantu po ovome; proizvod sa jednom varijantom ne mora da ima
            ništa.
          </span>
          <AttributesEditor rows={values.attributes} onChange={(rows) => set("attributes", rows)} errors={rowErrors} />
        </fieldset>

        <Field id="variant-sku" label="Šifra (SKU)" error={fromApi.sku}>
          <input
            id="variant-sku"
            className="input"
            value={values.sku}
            onChange={(event) => set("sku", event.target.value)}
            required
            maxLength={255}
            autoCapitalize="characters"
            spellCheck={false}
            autoComplete="off"
            {...invalid("variant-sku", fromApi.sku)}
          />
        </Field>

        <div className={styles.pair}>
          <Field id="variant-price" label="Cena (RSD)" error={fromApi.price}>
            <input
              id="variant-price"
              type="number"
              inputMode="decimal"
              className="input"
              value={values.price}
              onChange={(event) => set("price", event.target.value)}
              required
              min={0}
              step={0.01}
              {...invalid("variant-price", fromApi.price)}
            />
          </Field>
          <Field
            id="variant-compare"
            label="Stara cena"
            optional
            hint="Precrtana pored cene, kad je na akciji."
            error={compareTooLow ? "Stara cena mora biti veća od cene." : fromApi.compare_at_price}
          >
            <input
              id="variant-compare"
              type="number"
              inputMode="decimal"
              className="input"
              value={values.compareAt}
              onChange={(event) => set("compareAt", event.target.value)}
              min={0}
              step={0.01}
              {...invalid("variant-compare", compareTooLow || fromApi.compare_at_price, true)}
            />
          </Field>
        </div>

        <Field id="variant-weight" label="Težina u gramima" optional hint="Sa pakovanjem." error={fromApi.weight_grams}>
          <input
            id="variant-weight"
            type="number"
            inputMode="numeric"
            className="input"
            value={values.weight}
            onChange={(event) => set("weight", event.target.value)}
            min={0}
            step={1}
            {...invalid("variant-weight", fromApi.weight_grams, true)}
          />
        </Field>

        {adding &&
          (canSetStock ? (
            <Field
              id="variant-stock"
              label="Početno stanje"
              hint="Koliko komada ima na polici. Upisuje se u istoriju kao prijem robe."
              error={fromApi.stock}
            >
              <input
                id="variant-stock"
                type="number"
                inputMode="numeric"
                className="input"
                value={values.stock}
                onChange={(event) => set("stock", event.target.value)}
                min={0}
                step={1}
                required
                {...invalid("variant-stock", fromApi.stock, true)}
              />
            </Field>
          ) : (
            <p className={styles.hint}>Varijanta počinje sa 0 kom. Robu na stanje dodaje magacin kroz „Prijem robe”.</p>
          ))}

        <div>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={values.isActive}
              onChange={(event) => set("isActive", event.target.checked)}
              {...invalid("variant-active", fromApi.is_active)}
            />
            <span>
              Aktivna
              <span className={styles.hint}>
                Prodaje se u prodavnici. Isključena ostaje u starim porudžbinama i istoriji stanja.
              </span>
            </span>
          </label>
          {fromApi.is_active && (
            <p id="variant-active-error" className="form-error">
              {fromApi.is_active}
            </p>
          )}
        </div>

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

function Field({
  id,
  label,
  optional,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  optional?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {optional && <span className={styles.optional}> (nije obavezno)</span>}
      </label>
      {children}
      {hint && (
        <span id={`${id}-hint`} className={styles.hint}>
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className={styles.error}>
          {error}
        </span>
      )}
    </div>
  );
}

/** Red border, and screen readers read the error (and the hint, if any) with the input. */
function invalid(id: string, error: string | boolean | undefined, hasHint = false) {
  const describedBy = [hasHint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return { "aria-invalid": Boolean(error), "aria-describedby": describedBy || undefined };
}

type FieldName = "sku" | "price" | "compare_at_price" | "weight_grams" | "is_active" | "stock" | "attributes";

/** The API's 400, field by field, in Serbian: what's wrong and what to do. */
function fieldErrors(error: Error | null): Partial<Record<FieldName, string>> {
  if (!(error instanceof ApiError) || error.status !== 400) return {};
  if (typeof error.body !== "object" || error.body === null) return {};
  const known: Record<FieldName, string> = {
    sku: "Ovu šifru već ima druga varijanta. Svaka varijanta mora imati svoju.",
    price: "Upišite cenu: 0 ili više.",
    compare_at_price: "Stara cena mora biti veća od cene.",
    weight_grams: "Upišite težinu u celim gramima.",
    is_active:
      "Ovo je poslednja aktivna varijanta aktivnog proizvoda, pa bi proizvod ostao bez ičega za prodaju. Prvo prebacite proizvod u nacrt.",
    stock: "Vaša uloga ne može da dodaje stanje. Ostavite 0, a robu će uneti magacin.",
    attributes: "Osobine nisu ispravne.",
  };
  const errors: Partial<Record<FieldName, string>> = {};
  for (const field of Object.keys(error.body)) {
    if (field in known) errors[field as FieldName] = known[field as FieldName];
  }
  return errors;
}

function formErrorMessage(error: Error) {
  if (error instanceof ApiError) {
    if (error.status === 400) return "Nije sačuvano. Proverite označena polja.";
    if (error.status === 403) return "Vaša uloga ne može da menja varijante.";
    if (error.status === 404) return "Ova varijanta više ne postoji. Osvežite stranicu.";
  }
  return "Nije sačuvano. Proverite vezu i pokušajte ponovo.";
}
