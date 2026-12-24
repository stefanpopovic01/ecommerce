import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import { useWarnBeforeLeaving } from "../lib/useWarnBeforeLeaving";
import { stateText } from "../products/navigation";
import formStyles from "../products/ProductForm.module.css";
import productStyles from "../products/ProductPage.module.css";

import { benefitText, suggestCode, TYPE_HINTS, TYPE_LABELS } from "./codes";
import styles from "./Discounts.module.css";
import {
  apiErrors,
  changedFields,
  checkValues,
  EMPTY_FORM,
  formValues,
  toApi,
  type DiscountFormValues,
} from "./formValues";
import {
  useCreateDiscountCode,
  useDiscountCode,
  useUpdateDiscountCode,
  type DiscountCode,
  type DiscountType,
} from "./queries";

/** /popusti/novi */
export function NewDiscountPage() {
  const navigate = useNavigate();
  const create = useCreateDiscountCode();

  function submit(values: DiscountFormValues) {
    create.mutate(toApi(values), {
      onSuccess: (code) =>
        void navigate(`/popusti/${code.id}`, { state: { message: `Kod ${code.code} je napravljen.` } }),
    });
  }

  return (
    <>
      <Link to="/popusti" className={productStyles.back}>
        ← Popusti
      </Link>
      <PageHeader title="Novi kod za popust" />
      <DiscountForm
        initial={EMPTY_FORM}
        locked={false}
        onSubmit={submit}
        pending={create.isPending}
        error={create.error}
        cancelTo="/popusti"
      />
    </>
  );
}

/** /popusti/:id/izmena */
export function EditDiscountPage() {
  const { codeId = "" } = useParams();
  const code = useDiscountCode(codeId);
  const listSearch = stateText(useLocation().state, "listSearch");

  return (
    <>
      <Link to={`/popusti/${codeId}`} state={{ listSearch }} className={productStyles.back}>
        ← {code.data?.code ?? "Kod"}
      </Link>
      {code.isPending ? (
        <>
          <PageHeader title="Izmena koda" />
          <FormSkeleton />
        </>
      ) : code.isError ? (
        <div className={productStyles.error} role="alert">
          <p>
            {code.error instanceof ApiError && code.error.status === 404
              ? "Ovaj kod ne postoji. Možda je obrisan."
              : "Kod trenutno ne može da se učita."}
          </p>
          {!(code.error instanceof ApiError && code.error.status === 404) && (
            <button type="button" className="button" onClick={() => void code.refetch()}>
              Pokušaj ponovo
            </button>
          )}
        </div>
      ) : (
        <EditCode key={codeId} code={code.data} listSearch={listSearch} />
      )}
    </>
  );
}

function EditCode({ code, listSearch }: { code: DiscountCode; listSearch: string }) {
  const navigate = useNavigate();
  const save = useUpdateDiscountCode(code.id);
  // The values as the page opened: saving sends only what differs from these.
  const [initial] = useState(() => formValues(code));
  const codePath = `/popusti/${code.id}`;

  function backToCode(message: string) {
    void navigate(codePath, { state: { listSearch, message } });
  }

  function submit(values: DiscountFormValues) {
    const changes = changedFields(initial, values);
    if (Object.keys(changes).length === 0) {
      backToCode("Ništa nije promenjeno.");
      return;
    }
    save.mutate(changes, { onSuccess: () => backToCode("Izmene su sačuvane.") });
  }

  return (
    <>
      <PageHeader title={`Izmena: ${code.code}`} titleClassName={styles.title} />
      <DiscountForm
        initial={initial}
        locked={code.has_been_used}
        lockedCode={code}
        onSubmit={submit}
        pending={save.isPending}
        error={save.error}
        cancelTo={codePath}
        cancelState={{ listSearch }}
      />
    </>
  );
}

/**
 * The code's fields, for a new code and for editing one. Once a code has been used
 * (locked), its code, type and value are shown but can't be changed: old orders refer to them.
 */
function DiscountForm({
  initial,
  locked,
  lockedCode,
  onSubmit,
  pending,
  error,
  cancelTo,
  cancelState,
}: {
  initial: DiscountFormValues;
  locked: boolean;
  lockedCode?: DiscountCode;
  onSubmit: (values: DiscountFormValues) => void;
  pending: boolean;
  error: Error | null;
  cancelTo: string;
  cancelState?: unknown;
}) {
  const [values, setValues] = useState(initial);
  const [checked, setChecked] = useState<Partial<Record<keyof DiscountFormValues, string>>>({});
  const errors = { ...apiErrors(error), ...checked };
  const dirty = JSON.stringify(toApi(values)) !== JSON.stringify(toApi(initial));
  useWarnBeforeLeaving(dirty && !pending);

  function set<K extends keyof DiscountFormValues>(key: K, value: DiscountFormValues[K]) {
    setValues((old) => ({ ...old, [key]: value }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = checkValues(values);
    setChecked(found);
    if (Object.keys(found).length === 0) onSubmit(values);
  }

  // Staff in Serbia see "Europe/Belgrade"; someone abroad sees that the times are their own.
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <form onSubmit={submit} className={formStyles.form}>
      <div className={formStyles.layout}>
        <div className={formStyles.column}>
          <Panel title="Kod">
            {locked && lockedCode ? (
              <div className={styles.locked}>
                <p className={styles.code}>{lockedCode.code}</p>
                <p className={formStyles.hint}>
                  Kod je već korišćen, pa se kod, vrsta i iznos ne mogu menjati: stare porudžbine ih pominju. Za drugi
                  popust napravite novi kod.
                </p>
              </div>
            ) : (
              <Field
                id="discount-code"
                label="Kod"
                hint="Kupac ga unosi u korpi. Velika i mala slova se ne razlikuju."
                error={errors.code}
              >
                <div className={styles.codeRow}>
                  <input
                    id="discount-code"
                    className={`input ${styles.code}`}
                    value={values.code}
                    onChange={(event) => set("code", event.target.value.toUpperCase())}
                    required
                    minLength={3}
                    maxLength={50}
                    pattern="[A-Za-z0-9_\-]{3,50}"
                    title="Od 3 do 50 znakova: slova bez kvačica, brojevi, crtica i donja crta."
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    {...invalidProps("discount-code", errors.code, true)}
                  />
                  <button type="button" className="button" onClick={() => set("code", suggestCode())}>
                    Predloži
                  </button>
                </div>
              </Field>
            )}
            <Field
              id="discount-description"
              label="Opis za osoblje"
              optional
              hint="Kupci ga ne vide. Na primer: „Instagram, januar”."
              error={errors.description}
            >
              <input
                id="discount-description"
                className="input"
                value={values.description}
                onChange={(event) => set("description", event.target.value)}
                maxLength={255}
                {...invalidProps("discount-description", errors.description, true)}
              />
            </Field>
          </Panel>

          <Panel title="Popust">
            {locked && lockedCode ? (
              <div className={styles.locked}>
                <p>
                  {TYPE_LABELS[lockedCode.type]}: <strong>{benefitText(lockedCode)}</strong>
                </p>
              </div>
            ) : (
              <>
                <fieldset className={formStyles.statuses}>
                  <legend className={formStyles.visuallyHidden}>Vrsta popusta</legend>
                  {(Object.keys(TYPE_LABELS) as DiscountType[]).map((type) => (
                    <label key={type} className={formStyles.status}>
                      <input
                        type="radio"
                        name="type"
                        value={type}
                        checked={values.type === type}
                        onChange={() => set("type", type)}
                      />
                      <span>
                        {TYPE_LABELS[type]}
                        <span className={formStyles.hint}>{TYPE_HINTS[type]}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                {values.type !== "free_shipping" && (
                  <Field
                    id="discount-value"
                    label={values.type === "percentage" ? "Procenat" : "Iznos"}
                    error={errors.value}
                  >
                    <span className={styles.withUnit}>
                      <input
                        id="discount-value"
                        className="input"
                        type="number"
                        inputMode="decimal"
                        value={values.value}
                        onChange={(event) => set("value", event.target.value)}
                        required
                        min={0.01}
                        max={values.type === "percentage" ? 100 : undefined}
                        step={0.01}
                        {...invalidProps("discount-value", errors.value)}
                      />
                      <span className={styles.unit}>{values.type === "percentage" ? "%" : "RSD"}</span>
                    </span>
                  </Field>
                )}
              </>
            )}
            <Field
              id="discount-minimum"
              label="Minimalni iznos porudžbine"
              optional
              hint="Zbir cena proizvoda, bez dostave. Prazno: važi za svaku porudžbinu."
              error={errors.min_order_amount}
            >
              <span className={styles.withUnit}>
                <input
                  id="discount-minimum"
                  className="input"
                  type="number"
                  inputMode="decimal"
                  value={values.min_order_amount}
                  onChange={(event) => set("min_order_amount", event.target.value)}
                  min={0.01}
                  step={0.01}
                  {...invalidProps("discount-minimum", errors.min_order_amount, true)}
                />
                <span className={styles.unit}>RSD</span>
              </span>
            </Field>
          </Panel>
        </div>

        <div className={formStyles.column}>
          <Panel title="Važenje">
            <Field id="discount-starts" label="Važi od" optional hint="Prazno: odmah." error={errors.starts_at}>
              <input
                id="discount-starts"
                className="input"
                type="datetime-local"
                value={values.starts_at}
                onChange={(event) => set("starts_at", event.target.value)}
                {...invalidProps("discount-starts", errors.starts_at, true)}
              />
            </Field>
            <Field id="discount-ends" label="Važi do" optional hint="Prazno: bez roka." error={errors.ends_at}>
              <input
                id="discount-ends"
                className="input"
                type="datetime-local"
                value={values.ends_at}
                onChange={(event) => set("ends_at", event.target.value)}
                {...invalidProps("discount-ends", errors.ends_at, true)}
              />
            </Field>
            <p className={formStyles.hint}>Vreme po vremenskoj zoni ovog računara ({timeZone}).</p>
          </Panel>

          <Panel title="Ograničenja">
            <Field
              id="discount-limit"
              label="Ukupno korišćenja"
              optional
              hint="Prazno: bez ograničenja."
              error={errors.usage_limit}
            >
              <input
                id="discount-limit"
                className="input"
                type="number"
                inputMode="numeric"
                value={values.usage_limit}
                onChange={(event) => set("usage_limit", event.target.value)}
                min={1}
                step={1}
                {...invalidProps("discount-limit", errors.usage_limit, true)}
              />
            </Field>
            <Field
              id="discount-per-customer"
              label="Po kupcu"
              optional
              hint="Isti mejl ili telefon. Prazno: bez ograničenja."
              error={errors.usage_limit_per_email}
            >
              <input
                id="discount-per-customer"
                className="input"
                type="number"
                inputMode="numeric"
                value={values.usage_limit_per_email}
                onChange={(event) => set("usage_limit_per_email", event.target.value)}
                min={1}
                step={1}
                {...invalidProps("discount-per-customer", errors.usage_limit_per_email, true)}
              />
            </Field>
            <p className={formStyles.hint}>Otkazane porudžbine se ne računaju.</p>
          </Panel>

          <Panel title="Status">
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={values.is_active}
                onChange={(event) => set("is_active", event.target.checked)}
              />
              <span>
                Uključen
                <span className={formStyles.hint}>Isključen kod korpa ne prihvata, ali ostaje sačuvan.</span>
              </span>
            </label>
          </Panel>
        </div>
      </div>

      {(error || Object.keys(checked).length > 0) && (
        <p className="form-error" role="alert">
          {formErrorMessage(error)}
        </p>
      )}

      <div className={formStyles.buttons}>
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
    <section className={formStyles.panel}>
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
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className={formStyles.field}>
      <label htmlFor={id} className={formStyles.label}>
        {label}
        {optional && <span className={formStyles.optional}> (nije obavezno)</span>}
      </label>
      {children}
      {hint && (
        <span id={`${id}-hint`} className={formStyles.hint}>
          {hint}
        </span>
      )}
      {error && (
        <p id={`${id}-error`} className={formStyles.error}>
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

function formErrorMessage(error: Error | null) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Vaša uloga ne dozvoljava ovu radnju.";
    if (error.status === 404) return "Ovaj kod više ne postoji.";
  }
  if (error === null || (error instanceof ApiError && error.status === 400)) {
    return "Nije sačuvano. Proverite označena polja.";
  }
  return "Nije sačuvano. Proverite vezu i pokušajte ponovo.";
}

/** The form's shape while the code loads. */
function FormSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje" className={formStyles.layout}>
      <div className={formStyles.column}>
        <section className={formStyles.panel}>
          <span className={formStyles.bone} style={{ width: "6rem" }} />
          <span className={formStyles.bone} style={{ height: "2.5rem" }} />
          <span className={formStyles.bone} style={{ height: "8rem" }} />
        </section>
      </div>
      <div className={formStyles.column}>
        <section className={formStyles.panel}>
          <span className={formStyles.bone} style={{ width: "5rem" }} />
          <span className={formStyles.bone} style={{ height: "5rem" }} />
        </section>
      </div>
    </div>
  );
}
