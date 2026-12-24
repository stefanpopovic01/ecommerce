import { useRef, useState, type FormEvent, type ReactNode } from "react";

import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";
import { slugify } from "../products/productValues";

import pageStyles from "./Collections.module.css";
import { lastSortOrder } from "./home";
import { useCreateCollection, useUpdateCollection, type Collection, type CollectionChanges } from "./queries";

/**
 * Add a collection (collection is null) or edit one: name, address, description, whether
 * the shop shows it, and whether it's a row on the home page.
 */
export function CollectionDialog({
  collection,
  collections,
  onClose,
  onDone,
}: {
  collection: Collection | null;
  /** All of them: a new one goes last. */
  collections: Collection[];
  onClose: () => void;
  /** After saving, with the saved collection (a new one's page opens next). */
  onDone: (saved: Collection, message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const create = useCreateCollection();
  const update = useUpdateCollection();

  const [name, setName] = useState(collection?.name ?? "");
  const [slug, setSlug] = useState(collection?.slug ?? "");
  // A new collection's address follows its name until someone types in it; an existing one's never does.
  const [slugTouched, setSlugTouched] = useState(collection !== null);
  const [description, setDescription] = useState(collection?.description ?? "");
  const [isActive, setIsActive] = useState(collection?.is_active ?? true);
  const [showOnHome, setShowOnHome] = useState(collection?.show_on_home ?? false);

  const busy = create.isPending || update.isPending;
  const error = collection ? update.error : create.error;
  const fromApi = fieldErrors(error);

  function finish(saved: Collection, message: string) {
    onDone(saved, message);
    dialog.current?.close();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!collection) {
      create.mutate(
        {
          name: name.trim(),
          slug: slug.trim(),
          description: description.trim(),
          is_active: isActive,
          show_on_home: showOnHome,
          sort_order: lastSortOrder(collections), // last, not first
        },
        { onSuccess: (created) => finish(created, `Kolekcija „${created.name}” je dodata. Dodajte joj proizvode.`) },
      );
      return;
    }

    // Only what changed, like the other forms.
    const changes: CollectionChanges = {};
    if (name.trim() !== collection.name) changes.name = name.trim();
    if (slug.trim() !== collection.slug) changes.slug = slug.trim();
    if (description.trim() !== (collection.description ?? "")) changes.description = description.trim();
    if (isActive !== collection.is_active) changes.is_active = isActive;
    if (showOnHome !== collection.show_on_home) changes.show_on_home = showOnHome;
    if (Object.keys(changes).length === 0) {
      finish(collection, "Ništa nije promenjeno.");
      return;
    }
    update.mutate(
      { id: collection.id, changes },
      { onSuccess: (saved) => finish(saved, `Kolekcija „${saved.name}” je sačuvana.`) },
    );
  }

  const slugChanged = collection !== null && slug.trim() !== collection.slug;

  return (
    <Modal ref={dialog} labelledBy="collection-title" busy={busy} wide onClose={onClose}>
      <form onSubmit={submit} className={styles.form}>
        <h2 id="collection-title">{collection ? `Izmena: ${collection.name}` : "Nova kolekcija"}</h2>

        <Field id="collection-name" label="Naziv" error={fromApi.name}>
          <input
            id="collection-name"
            className="input"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (!slugTouched) setSlug(slugify(event.target.value));
            }}
            required
            maxLength={128}
            aria-invalid={fromApi.name ? true : undefined}
            aria-describedby={fromApi.name ? "collection-name-error" : undefined}
          />
        </Field>

        <Field
          id="collection-slug"
          label="Adresa"
          hint={`Mala slova, brojevi i crtice. Stranica u prodavnici: /kolekcija/${slug.trim() || "…"}`}
          error={fromApi.slug}
        >
          <input
            id="collection-slug"
            className="input"
            value={slug}
            onChange={(event) => {
              setSlugTouched(true);
              setSlug(event.target.value);
            }}
            required
            maxLength={128}
            // The same rule as products and categories: what the shop's links need.
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            title="Samo mala slova bez kvačica, brojevi i crtice između reči, na primer: pokloni-za-nju"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={fromApi.slug ? true : undefined}
            aria-describedby={fromApi.slug ? "collection-slug-hint collection-slug-error" : "collection-slug-hint"}
          />
        </Field>
        {slugChanged && (
          <p className={pageStyles.warning}>
            Stari link /kolekcija/{collection.slug} prestaje da radi. Ko ga ima, sa Google-a, iz poruke ili sačuvanog
            linka, dobiće stranicu koja ne postoji.
          </p>
        )}

        <Field
          id="collection-description"
          label="Opis"
          optional
          hint="Prikazuje se ispod naslova stranice kolekcije, a Google ga koristi kao opis stranice."
          error={fromApi.description}
        >
          <textarea
            id="collection-description"
            className={`input ${styles.textarea}`}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            aria-describedby="collection-description-hint"
          />
        </Field>

        <label className={styles.check}>
          <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
          <span>
            Aktivna
            <span className={styles.hint}>Prodavnica prikazuje njenu stranicu. Isključite da je sakrijete.</span>
          </span>
        </label>

        <label className={styles.check}>
          <input type="checkbox" checked={showOnHome} onChange={(event) => setShowOnHome(event.target.checked)} />
          <span>
            Na početnoj strani
            <span className={styles.hint}>
              Red proizvoda na početnoj strani prodavnice. Prikazuju se prve tri aktivne kolekcije s ovom oznakom, po
              redosledu sa liste kolekcija.
            </span>
          </span>
        </label>

        {error && (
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
  hint?: ReactNode;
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

type FieldName = "name" | "slug" | "description";

/** The API's 400 names the wrong fields, in English; each gets Serbian text that says what to do. */
function fieldErrors(error: Error | null): Partial<Record<FieldName, string>> {
  if (!(error instanceof ApiError) || error.status !== 400) return {};
  if (typeof error.body !== "object" || error.body === null) return {};
  const known: Record<FieldName, string> = {
    name: "Proverite naziv.",
    // The pattern already stops badly formed ones, so this is the address being taken.
    slug: "Ovu adresu već ima druga kolekcija. Izaberite drugu.",
    description: "Proverite opis.",
  };
  const errors: Partial<Record<FieldName, string>> = {};
  for (const field of Object.keys(error.body)) {
    if (field in known) errors[field as FieldName] = known[field as FieldName];
  }
  return errors;
}

function errorMessage(error: Error) {
  if (error instanceof ApiError) {
    if (error.status === 400) return "Nije sačuvano. Proverite označena polja.";
    if (error.status === 403) return "Vaša uloga ne dozvoljava ovu radnju.";
    if (error.status === 404) return "Ova kolekcija više ne postoji.";
  }
  return "Nije sačuvano. Proverite vezu i pokušajte ponovo.";
}
