import { useRef, useState, type FormEvent } from "react";

import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";
import { thumbnailUrl } from "../lib/image";
import { variantText } from "../orders/details";

import photoStyles from "./Photos.module.css";
import { useDeletePhoto, useUpdatePhoto, type PhotoChanges, type ProductDetail } from "./queries";

type Image = ProductDetail["images"][number];

const PREVIEW_SIZE = 240;

/**
 * One photo: its description for screen readers and Google, the variant it shows, making
 * it the main photo, and deleting it. Deleting asks first: the file goes from Cloudinary too.
 */
export function PhotoDialog({
  product,
  image,
  position,
  canChange,
  canDelete,
  onMakeMain,
  onClose,
  onDone,
}: {
  product: ProductDetail;
  image: Image;
  /** 1 for the main photo. */
  position: number;
  canChange: boolean;
  canDelete: boolean;
  onMakeMain: () => void;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const update = useUpdatePhoto(product.id);
  const remove = useDeletePhoto(product.id);
  const [altText, setAltText] = useState(image.alt_text ?? "");
  const [variant, setVariant] = useState(image.variant_id ?? "");
  const [confirming, setConfirming] = useState(false);
  const busy = update.isPending || remove.isPending;
  const url = thumbnailUrl(image.public_id ?? undefined, PREVIEW_SIZE);

  function finish(message: string) {
    onDone(message);
    dialog.current?.close();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    // Only what changed, like the other forms.
    const changes: PhotoChanges = {};
    if (altText.trim() !== (image.alt_text ?? "")) changes.alt_text = altText.trim();
    if (variant !== (image.variant_id ?? "")) changes.variant = variant || null;
    if (Object.keys(changes).length === 0) {
      finish("Ništa nije promenjeno.");
      return;
    }
    update.mutate({ imageId: image.id, changes }, { onSuccess: () => finish("Fotografija je sačuvana.") });
  }

  const error = update.error ?? remove.error;

  return (
    <Modal ref={dialog} labelledBy="photo-title" busy={busy} onClose={onClose}>
      {confirming ? (
        <div className={styles.form}>
          <h2 id="photo-title">Obrisati fotografiju {position}?</h2>
          <p>
            Briše se i fajl na Cloudinary-ju, pa se ne može vratiti.
            {position === 1 && " Glavna postaje sledeća fotografija."}
          </p>
          {error && <ErrorText error={error} />}
          <div className={styles.buttons}>
            <button type="button" className="button" onClick={() => setConfirming(false)} disabled={busy} autoFocus>
              Odustani
            </button>
            <button
              type="button"
              className="button button-danger-solid"
              disabled={busy}
              onClick={() => remove.mutate(image.id, { onSuccess: () => finish("Fotografija je obrisana.") })}
            >
              {remove.isPending ? "Brisanje…" : "Obriši"}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className={styles.form}>
          <h2 id="photo-title">Fotografija {position}</h2>
          <div className={photoStyles.preview}>
            {url ? <img src={url} alt="" /> : <span />}
            {position > 1 && canChange && (
              <button
                type="button"
                className="button button-small"
                disabled={busy}
                onClick={() => {
                  onMakeMain();
                  dialog.current?.close();
                }}
              >
                Postavi kao glavnu
              </button>
            )}
          </div>

          {canChange && (
            <>
              <div className={styles.field}>
                <label htmlFor="photo-alt" className={styles.label}>
                  Opis fotografije
                </label>
                <input
                  id="photo-alt"
                  className="input"
                  value={altText}
                  onChange={(event) => setAltText(event.target.value)}
                  maxLength={255}
                  aria-describedby="photo-alt-hint"
                />
                <span id="photo-alt-hint" className={styles.hint}>
                  Šta se vidi, za čitače ekrana i Google. Na primer: „Bočica seruma od 30 ml sa pipetom”. Prazno:
                  koristi se naziv proizvoda.
                </span>
              </div>

              {product.variants.length > 1 && (
                <div className={styles.field}>
                  <label htmlFor="photo-variant" className={styles.label}>
                    Varijanta na fotografiji
                  </label>
                  <select
                    id="photo-variant"
                    className="input"
                    value={variant}
                    onChange={(event) => setVariant(event.target.value)}
                    aria-describedby="photo-variant-hint"
                  >
                    <option value="">Ceo proizvod</option>
                    {product.variants.map((option) => (
                      <option key={option.id} value={option.id}>
                        {variantText(option.attributes) || "Osnovna varijanta"} ({option.sku})
                      </option>
                    ))}
                  </select>
                  <span id="photo-variant-hint" className={styles.hint}>
                    Kad kupac izabere ovu varijantu, prodavnica prikaže ovu fotografiju.
                  </span>
                </div>
              )}
            </>
          )}

          {error && <ErrorText error={error} />}

          <div className={`${styles.buttons} ${photoStyles.dialogButtons}`}>
            {canDelete && (
              <button
                type="button"
                className={`button button-danger ${photoStyles.delete}`}
                onClick={() => setConfirming(true)}
                disabled={busy}
              >
                Obriši
              </button>
            )}
            <button type="button" className="button" onClick={() => dialog.current?.close()} disabled={busy}>
              {canChange ? "Odustani" : "Zatvori"}
            </button>
            {canChange && (
              <button type="submit" className="button button-primary" disabled={busy}>
                {update.isPending ? "Čuvanje…" : "Sačuvaj"}
              </button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
}

function ErrorText({ error }: { error: Error }) {
  return (
    <p className="form-error" role="alert">
      {error instanceof ApiError && error.status === 403
        ? "Vaša uloga ne dozvoljava ovu radnju."
        : error instanceof ApiError && error.status === 404
          ? "Ova fotografija više ne postoji."
          : "Nije sačuvano. Proverite vezu i pokušajte ponovo."}
    </p>
  );
}
