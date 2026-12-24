import { useRef, useState, type DragEvent } from "react";

import { useCan } from "../auth/staff";
import { thumbnailUrl } from "../lib/image";

import { PhotoDialog } from "./PhotoDialog";
import { ACCEPTED_TYPES, addPhoto, fileProblem, getUploadSignature, MAX_PHOTOS } from "./photos";
import pageStyles from "./ProductPage.module.css";
import styles from "./Photos.module.css";
import { usePhotosAdded, useReorderPhotos, type ProductDetail } from "./queries";

const TILE_SIZE = 160;

/** A file on its way: shown as a tile until it's in the gallery, or with the reason it failed. */
type Upload = { key: number; name: string; error: string | null };
let nextKey = 0;

/**
 * The product's photos, the first one being the main photo (lists, Google, sharing).
 * Roles that may manage photos can add them (button or dropped files), move them, and
 * open one to edit or delete it.
 */
export function Photos({ product, onMessage }: { product: ProductDetail; onMessage: (message: string) => void }) {
  const can = useCan();
  const canAdd = can("catalog.add_productimage");
  const canMove = can("catalog.change_productimage");
  const canOpen = canMove || can("catalog.delete_productimage");

  const fileInput = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const added = usePhotosAdded(product.id);
  const reorder = useReorderPhotos(product.id);

  const images = product.images;
  const uploading = uploads.some((upload) => upload.error === null);
  const free = MAX_PHOTOS - images.length - uploads.filter((upload) => upload.error === null).length;

  /** Check the files, take as many as fit, and upload them one by one, in the order picked. */
  async function addFiles(files: File[]) {
    const problems = files.map(fileProblem).filter((problem) => problem !== null);
    const usable = files.filter((file) => fileProblem(file) === null);
    const taken = usable.slice(0, Math.max(free, 0));
    if (usable.length > taken.length) {
      problems.push(
        `${usable.length - taken.length} nije dodato: proizvod može imati najviše ${MAX_PHOTOS} fotografija.`,
      );
    }
    setNotes(problems);
    if (taken.length === 0) return;

    const batch = taken.map((file) => ({ key: nextKey++, name: file.name, error: null }));
    setUploads((old) => [...old.filter((upload) => upload.error === null), ...batch]);
    const fail = (key: number, error: string) =>
      setUploads((old) => old.map((upload) => (upload.key === key ? { ...upload, error } : upload)));

    let signature;
    try {
      signature = await getUploadSignature();
    } catch {
      batch.forEach((upload) => fail(upload.key, "Otpremanje nije počelo. Proverite vezu i pokušajte ponovo."));
      return;
    }

    let done = 0;
    for (const [index, file] of taken.entries()) {
      const { key } = batch[index];
      try {
        await addPhoto(product.id, file, signature);
        done++;
        // Each photo shows as soon as it's in. Its "Otprema se…" tile goes only once the
        // product is loaded again, so the photo doesn't disappear in between.
        await added();
        setUploads((old) => old.filter((upload) => upload.key !== key));
      } catch (error) {
        fail(key, error instanceof Error ? error.message : "Fotografija nije dodata.");
      }
    }
    if (done > 0) onMessage(done === 1 ? "Fotografija je dodata." : `Dodato fotografija: ${done}.`);
  }

  /** Move a photo one place left or right, or to the front. Focus stays on the button pressed. */
  function move(imageId: string, to: number, focusId: string) {
    const ids = images.map((image) => image.id).filter((id) => id !== imageId);
    ids.splice(to, 0, imageId);
    reorder.mutate(ids, {
      onSuccess: () => {
        onMessage(to === 0 ? "Glavna fotografija je promenjena." : "Redosled je sačuvan.");
        // React moves the tile in the page, and a moved button loses focus: give it back.
        requestAnimationFrame(() => document.getElementById(focusId)?.focus());
      },
      onError: () => onMessage("Redosled nije sačuvan: fotografije su se u međuvremenu promenile. Pokušajte ponovo."),
    });
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (canAdd) void addFiles(Array.from(event.dataTransfer.files));
  }

  const open = images.find((image) => image.id === openId);

  return (
    <section
      className={`${pageStyles.panel} ${dragging ? styles.dragging : ""}`}
      onDragOver={(event) => {
        if (!canAdd || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault(); // allows dropping here
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <div className={pageStyles.panelHeader}>
        <h2>Fotografije</h2>
        {canAdd && (
          <div className={styles.add}>
            <span className={styles.count}>
              {images.length} / {MAX_PHOTOS}
            </span>
            <button
              type="button"
              className="button button-small"
              onClick={() => fileInput.current?.click()}
              disabled={free <= 0}
            >
              Dodaj fotografije
            </button>
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPTED_TYPES.join(",")}
              multiple
              hidden
              onChange={(event) => {
                void addFiles(Array.from(event.target.files ?? []));
                event.target.value = ""; // so picking the same file again still counts as a change
              }}
            />
          </div>
        )}
      </div>

      {canAdd && (
        <p className={styles.hint}>
          JPG, PNG ili WebP, do 10 MB. Možete ih i prevući ovde. Prva fotografija je glavna: nju kupci vide u listi i na
          Google-u.
        </p>
      )}

      {notes.length > 0 && (
        <ul className={styles.notes} role="alert">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      {images.length === 0 && uploads.length === 0 ? (
        <p className={pageStyles.muted}>Nema fotografija.</p>
      ) : (
        <ol className={styles.grid} aria-busy={uploading || reorder.isPending}>
          {images.map((image, index) => {
            const url = thumbnailUrl(image.public_id ?? undefined, TILE_SIZE);
            const n = index + 1;
            return (
              <li key={image.id} className={styles.tile}>
                <div className={styles.frame}>
                  {url ? (
                    <img src={url} alt={image.alt_text || product.name} className={styles.image} />
                  ) : (
                    <span className={styles.image} />
                  )}
                  {index === 0 && <span className={styles.main}>Glavna</span>}
                  {image.variant_id && <span className={styles.variant}>{variantSku(product, image.variant_id)}</span>}
                </div>
                {(canMove || canOpen) && (
                  <div className={styles.tools}>
                    {canMove && (
                      <>
                        <button
                          type="button"
                          id={`photo-${image.id}-left`}
                          className="button button-small"
                          aria-label={`Pomeri fotografiju ${n} levo`}
                          disabled={index === 0 || reorder.isPending}
                          onClick={() =>
                            move(image.id, index - 1, `photo-${image.id}-${index - 1 === 0 ? "right" : "left"}`)
                          }
                        >
                          ‹
                        </button>
                        <button
                          type="button"
                          id={`photo-${image.id}-right`}
                          className="button button-small"
                          aria-label={`Pomeri fotografiju ${n} desno`}
                          disabled={index === images.length - 1 || reorder.isPending}
                          onClick={() =>
                            move(
                              image.id,
                              index + 1,
                              `photo-${image.id}-${index + 1 === images.length - 1 ? "left" : "right"}`,
                            )
                          }
                        >
                          ›
                        </button>
                      </>
                    )}
                    {canOpen && (
                      <button
                        type="button"
                        className={`button button-small ${styles.edit}`}
                        aria-label={`Izmeni fotografiju ${n}`}
                        onClick={() => setOpenId(image.id)}
                      >
                        Izmeni
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
          {uploads.map((upload) => (
            <li key={upload.key} className={styles.tile}>
              <div className={`${styles.frame} ${upload.error ? styles.failed : styles.uploading}`}>
                <span className={styles.status}>{upload.error ?? "Otprema se…"}</span>
              </div>
              <span className={styles.name}>{upload.name}</span>
              {upload.error && (
                <button
                  type="button"
                  className="button button-small"
                  onClick={() => setUploads((old) => old.filter((other) => other.key !== upload.key))}
                >
                  Skloni
                </button>
              )}
            </li>
          ))}
        </ol>
      )}

      {open && (
        <PhotoDialog
          product={product}
          image={open}
          position={images.indexOf(open) + 1}
          canChange={canMove}
          canDelete={can("catalog.delete_productimage")}
          onMakeMain={() => move(open.id, 0, `photo-${open.id}-right`)}
          onClose={() => setOpenId(null)}
          onDone={onMessage}
        />
      )}
    </section>
  );
}

function variantSku(product: ProductDetail, variantId: string) {
  return product.variants.find((variant) => variant.id === variantId)?.sku ?? "Varijanta";
}
