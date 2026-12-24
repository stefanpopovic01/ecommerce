import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";
import { thumbnailUrl } from "../lib/image";
import { categoryOptions, type Category } from "../products/categories";
import { ACCEPTED_TYPES, fileProblem, getUploadSignature, uploadToCloudinary } from "../products/photos";
import { slugify } from "../products/productValues";

import pageStyles from "./CategoriesPage.module.css";
import { useCreateCategory, useUpdateCategory, type CategoryChanges } from "./queries";
import { lastSortOrder, selfAndDescendants } from "./tree";

const PREVIEW_SIZE = 96;

type Field = "name" | "slug" | "parent" | "description" | "image";

/**
 * Add a category (category is null) or edit one: name, address, parent, description and
 * the picture for the shop's home page. A picked picture is uploaded only on "Sačuvaj",
 * so closing the dialog doesn't leave an unused file on Cloudinary.
 */
export function CategoryDialog({
  category,
  categories,
  canUpload,
  onClose,
  onDone,
}: {
  category: Category | null;
  categories: Category[];
  /** May upload pictures (the upload signature needs catalog.add_productimage). */
  canUpload: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const create = useCreateCategory();
  const update = useUpdateCategory();

  const [name, setName] = useState(category?.name ?? "");
  const [slug, setSlug] = useState(category?.slug ?? "");
  // A new category's address follows its name until someone types in it; an existing one's never does.
  const [slugTouched, setSlugTouched] = useState(category !== null);
  const [parent, setParent] = useState(category?.parent ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  /** The picture to save: the current one's id, or null for none. */
  const [image, setImage] = useState(category?.image ?? null);
  /** A picked file, not uploaded yet. */
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState("");

  const busy = uploading || create.isPending || update.isPending;
  const error = category ? update.error : create.error;
  const fromApi = fieldErrors(error);

  // The category itself and its subcategories can't be its parent: the API would refuse.
  const parentOptions = useMemo(() => {
    const excluded = category ? selfAndDescendants(categories, category.id) : new Set<string>();
    return categoryOptions(categories).filter((option) => !excluded.has(option.id));
  }, [categories, category]);

  // A preview of the picked file, straight from the computer; freed when it's replaced or the dialog closes.
  const filePreview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    return () => {
      if (filePreview) URL.revokeObjectURL(filePreview);
    };
  }, [filePreview]);
  const previewUrl = filePreview ?? thumbnailUrl(image ?? undefined, PREVIEW_SIZE);

  function finish(message: string) {
    onDone(message);
    dialog.current?.close();
  }

  function pickFile(picked: File | undefined) {
    if (!picked) return;
    const fileError = fileProblem(picked);
    setProblem(fileError ?? "");
    if (!fileError) setFile(picked);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setProblem("");

    let savedImage = image;
    if (file) {
      setUploading(true);
      try {
        savedImage = await uploadToCloudinary(file, await getUploadSignature());
      } catch (uploadError) {
        setProblem(uploadMessage(uploadError));
        return;
      } finally {
        setUploading(false);
      }
      // Uploaded: if saving fails now, trying again sends the same file instead of a second copy.
      setImage(savedImage);
      setFile(null);
    }

    const newParent = parent || null;
    if (!category) {
      create.mutate(
        {
          name: name.trim(),
          slug: slug.trim(),
          parent: newParent,
          description: description.trim(),
          image: savedImage,
          sort_order: lastSortOrder(categories, newParent), // last at its level, not first
        },
        { onSuccess: (created) => finish(`Kategorija „${created.name}” je dodata.`) },
      );
      return;
    }

    // Only what changed, like the other forms.
    const changes: CategoryChanges = {};
    if (name.trim() !== category.name) changes.name = name.trim();
    if (slug.trim() !== category.slug) changes.slug = slug.trim();
    if (description.trim() !== (category.description ?? "")) changes.description = description.trim();
    if (savedImage !== (category.image ?? null)) changes.image = savedImage;
    if (newParent !== (category.parent ?? null)) {
      changes.parent = newParent;
      changes.sort_order = lastSortOrder(categories, newParent); // last at the new level
    }
    if (Object.keys(changes).length === 0) {
      finish("Ništa nije promenjeno.");
      return;
    }
    update.mutate(
      { id: category.id, changes },
      { onSuccess: (saved) => finish(`Kategorija „${saved.name}” je sačuvana.`) },
    );
  }

  const slugChanged = category !== null && slug.trim() !== category.slug;

  return (
    <Modal ref={dialog} labelledBy="category-title" busy={busy} wide onClose={onClose}>
      <form onSubmit={submit} className={styles.form}>
        <h2 id="category-title">{category ? `Izmena: ${category.name}` : "Nova kategorija"}</h2>

        <Field id="category-name" label="Naziv" error={fromApi.name}>
          <input
            id="category-name"
            className="input"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (!slugTouched) setSlug(slugify(event.target.value));
            }}
            required
            maxLength={128}
            {...invalidProps("category-name", fromApi.name)}
          />
        </Field>

        <Field
          id="category-slug"
          label="Adresa"
          hint={`Mala slova, brojevi i crtice. Stranica u prodavnici: /kategorija/${slug.trim() || "…"}`}
          error={fromApi.slug}
        >
          <input
            id="category-slug"
            className="input"
            value={slug}
            onChange={(event) => {
              setSlugTouched(true);
              setSlug(event.target.value);
            }}
            required
            maxLength={128}
            // The same rule as a product's address: what the shop's links need.
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            title="Samo mala slova bez kvačica, brojevi i crtice između reči, na primer: nega-lica"
            autoCapitalize="off"
            spellCheck={false}
            {...invalidProps("category-slug", fromApi.slug, true)}
          />
        </Field>
        {slugChanged && (
          <p className={pageStyles.warning}>
            Stari link /kategorija/{category.slug} prestaje da radi. Ko ga ima, sa Google-a, iz poruke ili sačuvanog
            linka, dobiće stranicu koja ne postoji.
          </p>
        )}

        <Field
          id="category-parent"
          label="Nadređena kategorija"
          hint="Prazno: glavna kategorija, u meniju prodavnice."
          error={fromApi.parent}
        >
          <select
            id="category-parent"
            className="input"
            value={parent}
            onChange={(event) => setParent(event.target.value)}
            {...invalidProps("category-parent", fromApi.parent, true)}
          >
            <option value="">Nema (glavna kategorija)</option>
            {parentOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>

        <Field
          id="category-description"
          label="Opis"
          optional
          hint="Prikazuje se ispod naslova stranice kategorije, a Google ga koristi kao opis stranice."
          error={fromApi.description}
        >
          <textarea
            id="category-description"
            className={`input ${styles.textarea}`}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            {...invalidProps("category-description", fromApi.description, true)}
          />
        </Field>

        <div className={styles.field}>
          <span className={styles.label} id="category-image-label">
            Slika <span className={styles.optional}>(nije obavezna)</span>
          </span>
          <div className={pageStyles.picture}>
            {previewUrl ? <img src={previewUrl} alt="" /> : <span className={pageStyles.noPicture}>Nema slike</span>}
            <div className={pageStyles.pictureButtons}>
              {canUpload && (
                <button
                  type="button"
                  className="button button-small"
                  onClick={() => fileInput.current?.click()}
                  disabled={busy}
                  aria-describedby="category-image-label"
                >
                  {previewUrl ? "Zameni sliku" : "Izaberi sliku"}
                </button>
              )}
              {previewUrl && (
                <button
                  type="button"
                  className="button button-small"
                  disabled={busy}
                  onClick={() => {
                    setFile(null);
                    setImage(null);
                  }}
                >
                  Ukloni sliku
                </button>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPTED_TYPES.join(",")}
              hidden
              onChange={(event) => {
                pickFile(event.target.files?.[0]);
                event.target.value = ""; // so picking the same file again still counts as a change
              }}
            />
          </div>
          <span className={styles.hint}>
            Pločica kategorije na početnoj strani prodavnice (prikazuje se za prvih šest glavnih kategorija). JPG, PNG
            ili WebP, do 10 MB.
          </span>
          {fromApi.image && <span className={styles.error}>{fromApi.image}</span>}
        </div>

        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        {error && !problem && (
          <p className="form-error" role="alert">
            {errorMessage(error)}
          </p>
        )}

        <div className={styles.buttons}>
          <button type="button" className="button" onClick={() => dialog.current?.close()} disabled={busy}>
            Odustani
          </button>
          <button type="submit" className="button button-primary" disabled={busy}>
            {uploading ? "Otpremanje slike…" : create.isPending || update.isPending ? "Čuvanje…" : "Sačuvaj"}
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

/** Ties the input to its hint and error, so screen readers read them with it. */
function invalidProps(id: string, error: string | undefined, hasHint = false) {
  const describedBy = [hasHint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy || undefined };
}

/**
 * The API's 400 names the wrong fields, in English. Each known case gets Serbian text
 * that says what to do; anything else is marked with a general line.
 */
function fieldErrors(error: Error | null): Partial<Record<Field, string>> {
  if (!(error instanceof ApiError) || error.status !== 400) return {};
  if (typeof error.body !== "object" || error.body === null) return {};
  const known: Record<Field, string> = {
    name: "Na ovom nivou već postoji kategorija s ovim nazivom.",
    // The pattern already stops badly formed ones, so this is the address being taken.
    slug: "Ovu adresu već ima druga kategorija. Izaberite drugu.",
    parent: "Ova kategorija ne može ići ovde. Izaberite drugu nadređenu.",
    description: "Proverite ovu vrednost.",
    image: "Slika nije prihvaćena. Izaberite je ponovo.",
  };
  const errors: Partial<Record<Field, string>> = {};
  for (const field of Object.keys(error.body)) {
    if (field in known) errors[field as Field] = known[field as Field];
  }
  return errors;
}

function errorMessage(error: Error) {
  if (error instanceof ApiError) {
    if (error.status === 400) return "Nije sačuvano. Proverite označena polja.";
    if (error.status === 403) return "Vaša uloga ne dozvoljava ovu radnju.";
    if (error.status === 404) return "Ova kategorija više ne postoji.";
  }
  return "Nije sačuvano. Proverite vezu i pokušajte ponovo.";
}

function uploadMessage(error: unknown) {
  if (error instanceof ApiError) {
    return error.status === 403
      ? "Vaša uloga ne dozvoljava otpremanje slika."
      : "Slika nije otpremljena. Pokušajte ponovo.";
  }
  // uploadToCloudinary's own messages are already in Serbian.
  return error instanceof Error ? error.message : "Slika nije otpremljena. Pokušajte ponovo.";
}
