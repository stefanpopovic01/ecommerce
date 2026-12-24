import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, type To } from "react-router";

import { ApiError } from "../lib/api/query";

import { categoryOptions, type Category } from "./categories";
import { STATUS_LABELS, type ProductStatus } from "./labels";
import styles from "./ProductForm.module.css";
import { row, toApi, type AttributeRow, type ProductFormValues } from "./productValues";

// Google shows about this much of a result's title and description; longer text gets cut.
const TITLE_SHOWN = 60;
const DESCRIPTION_SHOWN = 160;

// What each status means for the shop, under its name.
const STATUS_HINTS: Record<ProductStatus, string> = {
  active: "Vidi se u prodavnici i može se kupiti.",
  draft: "Vidi se samo u panelu. Za proizvode koji još nisu spremni.",
  archived: "Sklonjen iz prodavnice. Ostaje u starim porudžbinama.",
};

/**
 * The product's own fields, for editing now and for a new product later (5c-3). The page
 * around it decides what saving means; the form checks what it can before sending, and
 * shows in Serbian what the API refused.
 */
export function ProductForm({
  initial,
  categories,
  onSubmit,
  pending,
  error,
  cancelTo,
  cancelState,
}: {
  initial: ProductFormValues;
  /** Loaded before the form shows: a <select> whose options arrive later keeps showing the first one. */
  categories: Category[];
  onSubmit: (values: ProductFormValues) => void;
  pending: boolean;
  error: Error | null;
  cancelTo: To;
  cancelState?: unknown;
}) {
  const [values, setValues] = useState(initial);
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const fromApi = fieldErrors(error);
  const dirty = JSON.stringify(toApi(values)) !== JSON.stringify(toApi(initial));
  useWarnBeforeLeaving(dirty && !pending);

  function set<K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) {
    setValues((old) => ({ ...old, [key]: value }));
  }

  function setRow(id: number, changes: Partial<AttributeRow>) {
    set(
      "attributes",
      values.attributes.map((old) => (old.id === id ? { ...old, ...changes } : old)),
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = checkAttributes(values.attributes);
    setRowErrors(errors);
    if (Object.keys(errors).length > 0) return;
    onSubmit(values);
  }

  const slugChanged = initial.slug !== "" && values.slug.trim() !== initial.slug;

  return (
    <form onSubmit={submit} className={styles.form}>
      <div className={styles.layout}>
        <div className={styles.column}>
          <Panel title="Osnovno">
            <Field id="product-name" label="Naziv" error={fromApi.name}>
              <input
                id="product-name"
                className="input"
                value={values.name}
                onChange={(event) => set("name", event.target.value)}
                required
                maxLength={255}
                {...invalidProps("product-name", fromApi.name)}
              />
            </Field>
            <Field id="product-description" label="Opis" optional error={fromApi.description}>
              <textarea
                id="product-description"
                className={`input ${styles.textarea}`}
                value={values.description}
                onChange={(event) => set("description", event.target.value)}
                rows={10}
                {...invalidProps("product-description", fromApi.description)}
              />
            </Field>
          </Panel>

          <Panel title="Osobine">
            <p className={styles.hint}>
              Prikazuju se na stranici proizvoda, svaka u svom redu: na primer „Tip kože: Suva i osetljiva”.
            </p>
            {values.attributes.length > 0 && (
              <ul className={styles.rows}>
                {values.attributes.map((attribute, index) => (
                  <li key={attribute.id} className={styles.row}>
                    <input
                      className="input"
                      aria-label={`Naziv osobine ${index + 1}`}
                      placeholder="Naziv"
                      value={attribute.name}
                      onChange={(event) => setRow(attribute.id, { name: event.target.value })}
                      maxLength={64}
                      {...invalidProps(`attribute-${attribute.id}`, rowErrors[attribute.id])}
                    />
                    <textarea
                      className={`input ${styles.textarea}`}
                      aria-label={`Vrednost osobine ${index + 1}`}
                      placeholder="Vrednost"
                      value={attribute.value}
                      onChange={(event) => setRow(attribute.id, { value: event.target.value })}
                      rows={2}
                    />
                    <button
                      type="button"
                      className="button button-small"
                      aria-label={`Ukloni osobinu ${attribute.name || index + 1}`}
                      onClick={() =>
                        set(
                          "attributes",
                          values.attributes.filter((old) => old.id !== attribute.id),
                        )
                      }
                    >
                      Ukloni
                    </button>
                    {rowErrors[attribute.id] && (
                      <p id={`attribute-${attribute.id}-error`} className={styles.error}>
                        {rowErrors[attribute.id]}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {fromApi.attributes && <p className={styles.error}>{fromApi.attributes}</p>}
            <div>
              <button
                type="button"
                className="button button-small"
                onClick={() => set("attributes", [...values.attributes, row()])}
              >
                Dodaj osobinu
              </button>
            </div>
          </Panel>

          <Panel title="Pretraživači">
            <p className={styles.hint}>Kako se proizvod vidi u rezultatima pretrage na Google-u.</p>
            <Field
              id="product-meta-title"
              label="Naslov"
              optional
              hint={
                <Counter
                  length={values.meta_title.trim().length}
                  shown={TITLE_SHOWN}
                  empty="Prazno: koristi se naziv."
                />
              }
              error={fromApi.meta_title}
            >
              <input
                id="product-meta-title"
                className="input"
                value={values.meta_title}
                onChange={(event) => set("meta_title", event.target.value)}
                maxLength={128}
                {...invalidProps("product-meta-title", fromApi.meta_title, true)}
              />
            </Field>
            <Field
              id="product-meta-description"
              label="Opis"
              optional
              hint={<Counter length={values.meta_description.trim().length} shown={DESCRIPTION_SHOWN} />}
              error={fromApi.meta_description}
            >
              <textarea
                id="product-meta-description"
                className={`input ${styles.textarea}`}
                value={values.meta_description}
                onChange={(event) => set("meta_description", event.target.value)}
                rows={3}
                {...invalidProps("product-meta-description", fromApi.meta_description, true)}
              />
            </Field>
          </Panel>
        </div>

        <div className={styles.column}>
          <Panel title="Status">
            <fieldset
              className={styles.statuses}
              aria-describedby={fromApi.status ? "product-status-error" : undefined}
            >
              <legend className={styles.visuallyHidden}>Status</legend>
              {(Object.keys(STATUS_LABELS) as ProductStatus[]).map((status) => (
                <label key={status} className={styles.status}>
                  <input
                    type="radio"
                    name="status"
                    value={status}
                    checked={values.status === status}
                    onChange={() => set("status", status)}
                  />
                  <span>
                    {STATUS_LABELS[status]}
                    <span className={styles.hint}>{STATUS_HINTS[status]}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {fromApi.status && (
              <p id="product-status-error" className={styles.error}>
                {fromApi.status}
              </p>
            )}
          </Panel>

          <Panel title="U prodavnici">
            <Field id="product-category" label="Kategorija" error={fromApi.category}>
              <select
                id="product-category"
                className="input"
                value={values.category}
                onChange={(event) => set("category", event.target.value)}
                {...invalidProps("product-category", fromApi.category)}
              >
                <option value="">Bez kategorije</option>
                {categoryOptions(categories).map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              id="product-slug"
              label="Adresa"
              hint={`Mala slova, brojevi i crtice. Stranica u prodavnici: /proizvod/${values.slug.trim() || "…"}`}
              error={fromApi.slug}
            >
              <input
                id="product-slug"
                className="input"
                value={values.slug}
                onChange={(event) => set("slug", event.target.value)}
                required
                maxLength={128}
                // The same rule the storefront's links need; the API's own is looser (it allows capitals and _).
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                title="Samo mala slova bez kvačica, brojevi i crtice između reči, na primer: krema-za-lice"
                autoCapitalize="off"
                spellCheck={false}
                {...invalidProps("product-slug", fromApi.slug, true)}
              />
            </Field>
            {slugChanged && (
              <p className={styles.warning}>
                Stari link prestaje da radi. Ko ga ima, sa Google-a, iz poruke ili sačuvanog linka, dobiće stranicu koja
                ne postoji.
              </p>
            )}
          </Panel>
        </div>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {formErrorMessage(error)}
        </p>
      )}

      <div className={styles.buttons}>
        <Link to={cancelTo} state={cancelState} className="button">
          Odustani
        </Link>
        <button type="submit" className="button button-primary" disabled={pending}>
          {pending ? "Čuvanje…" : "Sačuvaj"}
        </button>
      </div>
    </form>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.panel}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** A label, the input (children), a hint under it and the error, if any. */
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
  hint?: ReactNode;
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
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Red border, and screen readers read the error (and the hint, if there is one) with the input. */
function invalidProps(id: string, error: string | undefined, hasHint = false) {
  const describedBy = [hasHint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return { "aria-invalid": Boolean(error), "aria-describedby": describedBy || undefined };
}

/** "42 / 60 znakova", turning orange past what Google shows. */
function Counter({ length, shown, empty }: { length: number; shown: number; empty?: string }) {
  if (length === 0 && empty) return <>{empty}</>;
  const over = length > shown;
  return (
    <span className={over ? styles.over : undefined}>
      {length} / {shown} znakova{over && ": Google će prikazati samo početak."}
    </span>
  );
}

/** A row with a value needs a name, and two rows can't share one (the API keeps one value per name). */
function checkAttributes(rows: AttributeRow[]) {
  const errors: Record<number, string> = {};
  const seen = new Set<string>();
  for (const { id, name, value } of rows) {
    const key = name.trim();
    if (!key && value.trim()) errors[id] = "Upišite naziv osobine.";
    else if (key && seen.has(key)) errors[id] = `Osobina „${key}” je već upisana iznad.`;
    seen.add(key);
  }
  return errors;
}

/**
 * The API's 400 names the wrong fields, in English. Each known case gets Serbian text
 * that says what to do; anything else is marked with a general line.
 */
function fieldErrors(error: Error | null): Partial<Record<keyof ProductFormValues, string>> {
  if (!(error instanceof ApiError) || error.status !== 400) return {};
  if (typeof error.body !== "object" || error.body === null) return {};
  const known: Partial<Record<keyof ProductFormValues, string>> = {
    // The pattern above already stops badly formed ones, so this is the address being taken.
    slug: "Ovu adresu već ima drugi proizvod. Izaberite drugu.",
    status: "Aktivan proizvod mora imati bar jednu aktivnu varijantu. Sačuvajte ga kao nacrt.",
    category: "Ove kategorije više nema. Izaberite drugu.",
  };
  const errors: Partial<Record<keyof ProductFormValues, string>> = {};
  for (const field of Object.keys(error.body) as (keyof ProductFormValues)[]) {
    errors[field] = known[field] ?? "Proverite ovu vrednost.";
  }
  return errors;
}

function formErrorMessage(error: Error) {
  if (error instanceof ApiError) {
    if (error.status === 400) return "Nije sačuvano. Proverite označena polja.";
    if (error.status === 403) return "Vaša uloga ne dozvoljava izmenu proizvoda.";
    if (error.status === 404) return "Ovaj proizvod više ne postoji.";
  }
  return "Nije sačuvano. Proverite vezu i pokušajte ponovo.";
}

/**
 * Closing the tab or reloading with unsaved changes asks first (the browser's own
 * question). Links inside the panel don't: that needs react-router's useBlocker, which
 * works only with a data router, and the panel uses the plain BrowserRouter.
 */
function useWarnBeforeLeaving(when: boolean) {
  useEffect(() => {
    if (!when) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [when]);
}

/** The form's shape while the product loads. */
export function ProductFormSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje" className={styles.layout}>
      <div className={styles.column}>
        <section className={styles.panel}>
          <span className={styles.bone} style={{ width: "6rem" }} />
          <span className={styles.bone} style={{ height: "2.5rem" }} />
          <span className={styles.bone} style={{ height: "12rem" }} />
        </section>
      </div>
      <div className={styles.column}>
        <section className={styles.panel}>
          <span className={styles.bone} style={{ width: "5rem" }} />
          <span className={styles.bone} style={{ height: "6rem" }} />
        </section>
      </div>
    </div>
  );
}
