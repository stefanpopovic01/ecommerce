import { useRef } from "react";
import { Link } from "react-router";

import { Modal } from "../components/Modal";
import styles from "../components/Modal.module.css";
import { ApiError } from "../lib/api/query";
import { formatProductCount } from "../lib/format";
import type { Category } from "../products/categories";

import { useDeleteCategory } from "./queries";

/**
 * Delete a category, after asking. One with subcategories or products can't be deleted
 * (the API refuses, so a product never loses its category by accident): then the dialog
 * says what to move first instead of offering the button.
 */
export function DeleteCategoryDialog({
  category,
  childCount,
  onClose,
  onDone,
}: {
  category: Category;
  childCount: number;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const remove = useDeleteCategory();
  const blocked = childCount > 0 || category.product_count > 0;

  return (
    <Modal ref={dialog} labelledBy="delete-category-title" busy={remove.isPending} onClose={onClose}>
      <div className={styles.form}>
        <h2 id="delete-category-title">
          {blocked ? `Kategorija „${category.name}” ne može da se obriše` : `Obrisati kategoriju „${category.name}”?`}
        </h2>

        {blocked ? (
          <>
            {childCount > 0 && (
              <p>Ima podkategorije ({childCount}). Premestite ih pod drugu kategoriju ili ih prvo obrišite.</p>
            )}
            {category.product_count > 0 && (
              <p>
                U njoj je {formatProductCount(category.product_count)}. Premestite ih u drugu kategoriju na stranici
                proizvoda. <Link to={`/proizvodi?kategorija=${category.id}`}>Prikaži proizvode</Link>
              </p>
            )}
          </>
        ) : (
          <p>Kategorija nestaje iz prodavnice i njen link prestaje da radi.</p>
        )}

        {remove.error && (
          <p className="form-error" role="alert">
            {errorMessage(remove.error)}
          </p>
        )}

        <div className={styles.buttons}>
          <button
            type="button"
            className="button"
            onClick={() => dialog.current?.close()}
            disabled={remove.isPending}
            autoFocus
          >
            {blocked ? "Zatvori" : "Odustani"}
          </button>
          {!blocked && (
            <button
              type="button"
              className="button button-danger-solid"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(category.id, {
                  onSuccess: () => {
                    onDone(`Kategorija „${category.name}” je obrisana.`);
                    dialog.current?.close();
                  },
                })
              }
            >
              {remove.isPending ? "Brisanje…" : "Obriši"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function errorMessage(error: Error) {
  if (error instanceof ApiError) {
    // Someone added a product or a subcategory meanwhile; the list has reloaded, so the dialog now says which.
    if (error.status === 400) return "Kategorija u međuvremenu ima proizvode ili podkategorije.";
    if (error.status === 403) return "Vaša uloga ne dozvoljava ovu radnju.";
    if (error.status === 404) return "Ova kategorija je već obrisana.";
  }
  return "Nije obrisano. Proverite vezu i pokušajte ponovo.";
}
