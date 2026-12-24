import type { ReactNode } from "react";

import styles from "../components/Modal.module.css";

import { AttributesEditor } from "./AttributesEditor";
import type { VariantProblems, VariantValues } from "./variantValues";

/**
 * One variant's fields: what sets it apart, SKU, prices, weight, active, and (for a new
 * variant) starting stock. Used in the variant dialog and on the new-product page, where
 * there can be several: idPrefix keeps each one's input ids apart.
 */
export function VariantFields({
  idPrefix,
  values,
  onChange,
  problems,
  isNew,
  canSetStock,
}: {
  idPrefix: string;
  values: VariantValues;
  onChange: (values: VariantValues) => void;
  problems: VariantProblems;
  /** A new variant can start with stock; an existing one changes only through Prijem robe and Popis. */
  isNew: boolean;
  canSetStock: boolean;
}) {
  const errors = problems.fields;
  const id = (name: string) => `${idPrefix}-${name}`;

  function set<K extends keyof VariantValues>(key: K, value: VariantValues[K]) {
    onChange({ ...values, [key]: value });
  }

  return (
    <>
      <fieldset className={styles.fieldset}>
        <legend>Po čemu se razlikuje</legend>
        <span className={styles.hint}>
          Na primer „Zapremina: 30 ml”. Kupac bira varijantu po ovome; proizvod sa jednom varijantom ne mora da ima
          ništa.
        </span>
        <AttributesEditor
          rows={values.attributes}
          onChange={(rows) => set("attributes", rows)}
          errors={problems.rows}
        />
      </fieldset>

      <Field id={id("sku")} label="Šifra (SKU)" error={errors.sku}>
        <input
          id={id("sku")}
          className="input"
          value={values.sku}
          onChange={(event) => set("sku", event.target.value)}
          required
          maxLength={255}
          autoCapitalize="characters"
          spellCheck={false}
          autoComplete="off"
          {...invalid(id("sku"), errors.sku)}
        />
      </Field>

      <div className={styles.pair}>
        <Field id={id("price")} label="Cena (RSD)" error={errors.price}>
          <input
            id={id("price")}
            type="number"
            inputMode="decimal"
            className="input"
            value={values.price}
            onChange={(event) => set("price", event.target.value)}
            required
            min={0}
            step={0.01}
            {...invalid(id("price"), errors.price)}
          />
        </Field>
        <Field
          id={id("compare")}
          label="Stara cena"
          optional
          hint="Precrtana pored cene, kad je na akciji."
          error={errors.compare_at_price}
        >
          <input
            id={id("compare")}
            type="number"
            inputMode="decimal"
            className="input"
            value={values.compareAt}
            onChange={(event) => set("compareAt", event.target.value)}
            min={0}
            step={0.01}
            {...invalid(id("compare"), errors.compare_at_price, true)}
          />
        </Field>
      </div>

      <Field id={id("weight")} label="Težina u gramima" optional hint="Sa pakovanjem." error={errors.weight_grams}>
        <input
          id={id("weight")}
          type="number"
          inputMode="numeric"
          className="input"
          value={values.weight}
          onChange={(event) => set("weight", event.target.value)}
          min={0}
          step={1}
          {...invalid(id("weight"), errors.weight_grams, true)}
        />
      </Field>

      {isNew &&
        (canSetStock ? (
          <Field
            id={id("stock")}
            label="Početno stanje"
            hint="Koliko komada ima na polici. Upisuje se u istoriju kao prijem robe."
            error={errors.stock}
          >
            <input
              id={id("stock")}
              type="number"
              inputMode="numeric"
              className="input"
              value={values.stock}
              onChange={(event) => set("stock", event.target.value)}
              min={0}
              step={1}
              required
              {...invalid(id("stock"), errors.stock, true)}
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
            {...invalid(id("active"), errors.is_active)}
          />
          <span>
            Aktivna
            <span className={styles.hint}>
              Prodaje se u prodavnici. Isključena ostaje u starim porudžbinama i istoriji stanja.
            </span>
          </span>
        </label>
        {errors.is_active && (
          <p id={`${id("active")}-error`} className="form-error">
            {errors.is_active}
          </p>
        )}
      </div>
    </>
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
function invalid(id: string, error: string | undefined, hasHint = false) {
  const describedBy = [hasHint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return { "aria-invalid": Boolean(error), "aria-describedby": describedBy || undefined };
}
