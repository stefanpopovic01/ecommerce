import { useRef, useState, type FormEvent, type ReactNode } from "react";

import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";

import { lastSortOrder } from "./labels";
import {
  useCouriers,
  useCreateShippingMethod,
  useUpdateShippingMethod,
  type MethodChanges,
  type ShippingMethod,
} from "./queries";
import pageStyles from "./Shipping.module.css";

type Values = {
  name: string;
  description: string;
  price: string;
  free_over: string; // "" = never free
  days_min: string; // both "" = don't show a delivery time
  days_max: string;
  requires_address: boolean;
  courier: string;
  is_active: boolean;
};

type FieldName = keyof Values;

/** "450.00" -> "450": the number box shows what was typed, not the database's decimals. */
const plain = (amount: string | null | undefined) => (amount ? String(Number(amount)) : "");

function initialValues(method: ShippingMethod | null): Values {
  return {
    name: method?.name ?? "",
    description: method?.description ?? "",
    price: method ? plain(method.price) || "0" : "",
    free_over: plain(method?.free_over),
    days_min: method?.estimated_days_min == null ? "" : String(method.estimated_days_min),
    days_max: method?.estimated_days_max == null ? "" : String(method.estimated_days_max),
    requires_address: method?.requires_address ?? true,
    courier: method?.courier ?? "manual",
    is_active: method?.is_active ?? true,
  };
}

/** The values as the API takes them. Empty means "none" (null), never 0. */
function toApi(values: Values): MethodChanges {
  const days = (text: string) => (text.trim() === "" ? null : Number(text));
  return {
    name: values.name.trim(),
    description: values.description.trim(),
    price: values.price.trim(),
    free_over: values.free_over.trim() || null,
    estimated_days_min: days(values.days_min),
    estimated_days_max: days(values.days_max),
    requires_address: values.requires_address,
    courier: values.courier as ShippingMethod["courier"],
    is_active: values.is_active,
  };
}

/** What the browser's own rules can't check. */
function check(values: Values): Partial<Record<FieldName, string>> {
  const min = values.days_min.trim();
  const max = values.days_max.trim();
  if ((min === "") !== (max === "")) {
    // Checkout shows the delivery time only with both numbers: one alone would never show.
    return { [min === "" ? "days_min" : "days_max"]: "Unesite oba broja, ili ostavite oba prazna." };
  }
  if (min !== "" && Number(max) < Number(min)) return { days_max: "Ne može biti manje od „od”." };
  return {};
}

/** Add a shipping method (method is null) or edit one. */
export function MethodDialog({
  method,
  methods,
  onClose,
  onDone,
}: {
  method: ShippingMethod | null;
  /** All of them: a new one goes last. */
  methods: ShippingMethod[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const create = useCreateShippingMethod();
  const update = useUpdateShippingMethod();
  const couriers = useCouriers();
  const [initial] = useState(() => initialValues(method));
  const [values, setValues] = useState(initial);
  const [checked, setChecked] = useState<Partial<Record<FieldName, string>>>({});

  const busy = create.isPending || update.isPending;
  const error = method ? update.error : create.error;
  const errors = { ...apiErrors(error), ...checked };

  function set<K extends FieldName>(key: K, value: Values[K]) {
    setValues((old) => ({ ...old, [key]: value }));
  }

  function finish(message: string) {
    onDone(message);
    dialog.current?.close();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = check(values);
    setChecked(found);
    if (Object.keys(found).length > 0) return;

    if (!method) {
      create.mutate(
        { ...toApi(values), sort_order: lastSortOrder(methods) }, // last, not first
        { onSuccess: (created) => finish(`Metoda „${created.name}” je dodata.`) },
      );
      return;
    }

    // Only what changed, like the other forms.
    const before: Record<string, unknown> = toApi(initial);
    const changes = Object.fromEntries(
      Object.entries(toApi(values)).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(before[field])),
    ) as MethodChanges;
    if (Object.keys(changes).length === 0) {
      finish("Ništa nije promenjeno.");
      return;
    }
    update.mutate({ id: method.id, changes }, { onSuccess: (saved) => finish(`Metoda „${saved.name}” je sačuvana.`) });
  }

  // Shown only when there's a real choice: with "manual" alone, it would be a dropdown of one.
  const courierChoices = couriers.data ?? [];

  return (
    <Modal ref={dialog} labelledBy="method-title" busy={busy} wide onClose={onClose}>
      <form onSubmit={submit} className={styles.form}>
        <h2 id="method-title">{method ? `Izmena: ${method.name}` : "Nova metoda dostave"}</h2>

        <Field
          id="method-name"
          label="Naziv"
          hint="Kupac ga bira u korpi, na primer „Dostava na adresu”."
          error={errors.name}
        >
          <input
            id="method-name"
            className="input"
            value={values.name}
            onChange={(event) => set("name", event.target.value)}
            required
            maxLength={100}
            {...describe("method-name", errors.name, true)}
          />
        </Field>

        <Field
          id="method-description"
          label="Opis"
          optional
          hint="Kupci ga vide u korpi, ispod naziva. Na primer „Samo za Beograd” ili adresa radnje."
          error={errors.description}
        >
          <input
            id="method-description"
            className="input"
            value={values.description}
            onChange={(event) => set("description", event.target.value)}
            maxLength={255}
            {...describe("method-description", errors.description, true)}
          />
        </Field>

        <div className={pageStyles.twoFields}>
          <Field id="method-price" label="Cena" hint="0 za besplatnu." error={errors.price}>
            <span className={pageStyles.withUnit}>
              <input
                id="method-price"
                className="input"
                type="number"
                inputMode="decimal"
                value={values.price}
                onChange={(event) => set("price", event.target.value)}
                required
                min={0}
                step={0.01}
                {...describe("method-price", errors.price, true)}
              />
              <span className={pageStyles.unit}>RSD</span>
            </span>
          </Field>
          <Field
            id="method-free-over"
            label="Besplatno od"
            optional
            hint="Zbir cena proizvoda u korpi. Prazno: nikad besplatno."
            error={errors.free_over}
          >
            <span className={pageStyles.withUnit}>
              <input
                id="method-free-over"
                className="input"
                type="number"
                inputMode="decimal"
                value={values.free_over}
                onChange={(event) => set("free_over", event.target.value)}
                min={0.01}
                step={0.01}
                {...describe("method-free-over", errors.free_over, true)}
              />
              <span className={pageStyles.unit}>RSD</span>
            </span>
          </Field>
        </div>

        <fieldset className={pageStyles.days}>
          <legend className={styles.label}>
            Rok isporuke, u radnim danima <span className={styles.optional}>(nije obavezno)</span>
          </legend>
          <div className={pageStyles.twoFields}>
            <Field id="method-days-min" label="Od" error={errors.days_min}>
              <input
                id="method-days-min"
                className="input"
                type="number"
                inputMode="numeric"
                value={values.days_min}
                onChange={(event) => set("days_min", event.target.value)}
                min={0}
                step={1}
                {...describe("method-days-min", errors.days_min)}
              />
            </Field>
            <Field id="method-days-max" label="Do" error={errors.days_max}>
              <input
                id="method-days-max"
                className="input"
                type="number"
                inputMode="numeric"
                value={values.days_max}
                onChange={(event) => set("days_max", event.target.value)}
                min={0}
                step={1}
                {...describe("method-days-max", errors.days_max)}
              />
            </Field>
          </div>
          <span className={styles.hint}>
            Za tačan broj dana upišite isti broj u oba polja. Prazno: rok se ne prikazuje.
          </span>
        </fieldset>

        {courierChoices.length > 1 && (
          <Field id="method-courier" label="Kurir" error={errors.courier}>
            <select
              id="method-courier"
              className="input"
              value={values.courier}
              onChange={(event) => set("courier", event.target.value)}
            >
              {courierChoices.map((courier) => (
                <option key={courier.code} value={courier.code}>
                  {courier.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        <label className={styles.check}>
          <input
            type="checkbox"
            checked={values.requires_address}
            onChange={(event) => set("requires_address", event.target.checked)}
          />
          <span>
            Potrebna adresa
            <span className={styles.hint}>Kupac upisuje adresu za dostavu. Isključite za lično preuzimanje.</span>
          </span>
        </label>

        <label className={styles.check}>
          <input
            type="checkbox"
            checked={values.is_active}
            onChange={(event) => set("is_active", event.target.checked)}
          />
          <span>
            Uključena
            <span className={styles.hint}>
              Kupci je vide u korpi. Isključena ostaje sačuvana, sa starim porudžbinama.
            </span>
          </span>
        </label>

        {(error || Object.keys(checked).length > 0) && (
          <p className="form-error" role="alert">
            {errorMessage(error)}
          </p>
        )}

        <div className={styles.buttons}>
          <button type="button" className="button" onClick={() => dialog.current?.close()} disabled={busy}>
            Odustani
          </button>
          <button type="submit" className="button button-primary" disabled={busy}>
            {busy ? "Čuvanje…" : "Sačuvaj"}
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
        {label} {optional && <span className={styles.optional}>(nije obavezno)</span>}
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

/** Red border, and screen readers read the error (and the hint, if there is one) with the input. */
function describe(id: string, error: string | undefined, hasHint = false) {
  const describedBy = [hasHint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy || undefined };
}

/** The API's 400 names the wrong fields, in English (shipping/serializers.py); each gets Serbian text. */
function apiErrors(error: Error | null): Partial<Record<FieldName, string>> {
  if (!(error instanceof ApiError) || error.status !== 400) return {};
  if (typeof error.body !== "object" || error.body === null) return {};
  const known: Record<string, [FieldName, string]> = {
    name: ["name", "Unesite naziv, najviše 100 znakova."],
    description: ["description", "Opis može imati najviše 255 znakova."],
    price: ["price", "Unesite cenu: 0 ili više."],
    free_over: ["free_over", "Unesite iznos veći od 0, ili ostavite prazno."],
    estimated_days_min: ["days_min", "Unesite ceo broj, 0 ili više."],
    estimated_days_max: ["days_max", "Ne može biti manje od „od”."],
    courier: ["courier", "Izaberite kurira sa liste."],
  };
  const errors: Partial<Record<FieldName, string>> = {};
  for (const field of Object.keys(error.body)) {
    if (field in known) errors[known[field][0]] = known[field][1];
  }
  return errors;
}

function errorMessage(error: Error | null) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Vaša uloga ne dozvoljava ovu radnju.";
    if (error.status === 404) return "Ova metoda više ne postoji.";
  }
  if (error === null || (error instanceof ApiError && error.status === 400)) {
    return "Nije sačuvano. Proverite označena polja.";
  }
  return "Nije sačuvano. Proverite vezu i pokušajte ponovo.";
}
