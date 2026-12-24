import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router";

import { useCan } from "../auth/staff";
import list from "../components/ListPage.module.css";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import { formatProductCount } from "../lib/format";
import { thumbnailUrl } from "../lib/image";
import type { Category } from "../products/categories";
import productStyles from "../products/ProductPage.module.css";
import { useCategories } from "../products/queries";

import styles from "./CategoriesPage.module.css";
import { CategoryDialog } from "./CategoryDialog";
import { DeleteCategoryDialog } from "./DeleteCategoryDialog";
import { useReorderCategories } from "./queries";
import { childrenByParent, moved } from "./tree";

const THUMB_SIZE = 40;

/** Which dialog is open, by category id: it then always shows the category as it is now. */
type OpenDialog = { kind: "new" } | { kind: "edit" | "delete"; id: string } | null;

type Step = -1 | 1;

/**
 * Kategorije: the shop's category tree, each subcategory under its parent. Katalog and
 * Administrator add, edit, move and delete; others only see it.
 */
export function CategoriesPage() {
  const can = useCan();
  const categories = useCategories();
  const reorder = useReorderCategories();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [message, setMessage] = useState("");
  /** The move button to focus once the list is in its new order. */
  const [focusMove, setFocusMove] = useState<{ id: string; step: Step } | null>(null);

  const all = categories.data ?? [];
  const levels = childrenByParent(all);
  const opened = dialog && dialog.kind !== "new" ? all.find((category) => category.id === dialog.id) : undefined;

  // The moved row is re-placed in the page, which takes focus off its button: put it back,
  // on the other arrow if this one is now disabled (the row reached the top or bottom).
  useEffect(() => {
    if (!focusMove) return;
    const button = document.querySelector<HTMLButtonElement>(`[data-move="${focusMove.id}:${focusMove.step}"]`);
    const other = document.querySelector<HTMLButtonElement>(`[data-move="${focusMove.id}:${-focusMove.step}"]`);
    (button && !button.disabled ? button : other)?.focus();
  }, [focusMove, categories.data]);

  function move(category: Category, siblings: Category[], step: Step) {
    const ids = siblings.map((sibling) => sibling.id);
    setMessage("");
    reorder.mutate(
      { parent: category.parent ?? null, category_ids: moved(ids, category.id, step) },
      {
        onSuccess: () => {
          setFocusMove({ id: category.id, step });
          setMessage(`„${category.name}” je pomerena ${step < 0 ? "gore" : "dole"}.`);
        },
      },
    );
  }

  const actions = {
    canChange: can("catalog.change_category"),
    canDelete: can("catalog.delete_category"),
    moving: reorder.isPending,
    onMove: move,
    onEdit: (category: Category) => setDialog({ kind: "edit", id: category.id }),
    onDelete: (category: Category) => setDialog({ kind: "delete", id: category.id }),
  };

  return (
    <>
      <PageHeader title="Kategorije">
        {can("catalog.add_category") && (
          <button type="button" className="button button-primary" onClick={() => setDialog({ kind: "new" })}>
            Nova kategorija
          </button>
        )}
      </PageHeader>
      <p className={styles.note}>
        Redosled je isti kao u meniju prodavnice. Promene se u prodavnici vide za oko minut.
      </p>

      {/* Always on the page, so screen readers announce the text when it appears. */}
      <p role="status" className={message ? productStyles.result : undefined}>
        {message}
      </p>

      {reorder.error && (
        <p className={`form-error ${styles.moveError}`} role="alert">
          {reorder.error instanceof ApiError && reorder.error.status === 400
            ? "Neko je u međuvremenu menjao kategorije. Lista je osvežena, pokušajte ponovo."
            : "Redosled nije sačuvan. Proverite vezu i pokušajte ponovo."}
        </p>
      )}

      {categories.isPending ? (
        <CategoriesSkeleton />
      ) : categories.isError ? (
        <div className={list.empty} role="alert">
          <p>Kategorije trenutno ne mogu da se učitaju.</p>
          <button type="button" className="button" onClick={() => void categories.refetch()}>
            Pokušaj ponovo
          </button>
        </div>
      ) : all.length === 0 ? (
        <div className={list.empty}>
          <p>Još nema kategorija.</p>
        </div>
      ) : (
        <Level categories={levels.get(null) ?? []} levels={levels} depth={0} actions={actions} />
      )}

      {dialog?.kind === "new" && (
        <CategoryDialog
          category={null}
          categories={all}
          canUpload={can("catalog.add_productimage")}
          onClose={() => setDialog(null)}
          onDone={setMessage}
        />
      )}
      {dialog?.kind === "edit" && opened && (
        <CategoryDialog
          category={opened}
          categories={all}
          canUpload={can("catalog.add_productimage")}
          onClose={() => setDialog(null)}
          onDone={setMessage}
        />
      )}
      {dialog?.kind === "delete" && opened && (
        <DeleteCategoryDialog
          category={opened}
          childCount={levels.get(opened.id)?.length ?? 0}
          onClose={() => setDialog(null)}
          onDone={setMessage}
        />
      )}
    </>
  );
}

type Actions = {
  canChange: boolean;
  canDelete: boolean;
  moving: boolean;
  onMove: (category: Category, siblings: Category[], step: Step) => void;
  onEdit: (category: Category) => void;
  onDelete: (category: Category) => void;
};

/** One level of the tree: a list, each category followed by its own subcategories. */
function Level({
  categories,
  levels,
  depth,
  actions,
}: {
  categories: Category[];
  levels: Map<string | null, Category[]>;
  depth: number;
  actions: Actions;
}) {
  return (
    <ul className={depth === 0 ? styles.tree : styles.level}>
      {categories.map((category, index) => {
        const children = levels.get(category.id) ?? [];
        return (
          <li key={category.id}>
            <Row
              category={category}
              siblings={categories}
              first={index === 0}
              last={index === categories.length - 1}
              depth={depth}
              actions={actions}
            />
            {children.length > 0 && <Level categories={children} levels={levels} depth={depth + 1} actions={actions} />}
          </li>
        );
      })}
    </ul>
  );
}

function Row({
  category,
  siblings,
  first,
  last,
  depth,
  actions,
}: {
  category: Category;
  siblings: Category[];
  first: boolean;
  last: boolean;
  depth: number;
  actions: Actions;
}) {
  const url = thumbnailUrl(category.image ?? undefined, THUMB_SIZE);
  const { canChange, canDelete, moving } = actions;

  return (
    // --depth indents the name only, so the counts and buttons line up at every level.
    <div className={styles.row} style={{ "--depth": depth } as CSSProperties}>
      <div className={depth > 0 ? `${styles.name} ${styles.sub}` : styles.name}>
        {url ? <img src={url} alt="" className={styles.thumb} /> : <span className={styles.thumb} />}
        <span>
          <strong>{category.name}</strong>
          <span className={styles.slug}>/kategorija/{category.slug}</span>
        </span>
      </div>

      <div className={styles.count}>
        {category.product_count > 0 ? (
          <Link to={`/proizvodi?kategorija=${category.id}`}>{formatProductCount(category.product_count)}</Link>
        ) : (
          <span className={styles.muted}>Nema proizvoda</span>
        )}
      </div>

      {(canChange || canDelete) && (
        <div className={styles.actions}>
          {canChange && siblings.length > 1 && (
            <span className={styles.moves}>
              <button
                type="button"
                className="button button-small"
                data-move={`${category.id}:-1`}
                aria-label={`Pomeri „${category.name}” gore`}
                disabled={first || moving}
                onClick={() => actions.onMove(category, siblings, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                className="button button-small"
                data-move={`${category.id}:1`}
                aria-label={`Pomeri „${category.name}” dole`}
                disabled={last || moving}
                onClick={() => actions.onMove(category, siblings, 1)}
              >
                ↓
              </button>
            </span>
          )}
          {canChange && (
            <button
              type="button"
              className="button button-small"
              aria-label={`Izmeni „${category.name}”`}
              onClick={() => actions.onEdit(category)}
            >
              Izmeni
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              className="button button-small button-danger"
              aria-label={`Obriši „${category.name}”`}
              onClick={() => actions.onDelete(category)}
            >
              Obriši
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The tree's shape while it loads. */
function CategoriesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje kategorija" className={styles.skeleton}>
      {[0, 1, 1, 1, 0, 1, 0].map((depth, index) => (
        <div key={index} className={styles.skeletonRow} style={{ paddingLeft: `${depth * 2}rem` }}>
          <span style={{ width: "2.5rem", height: "2.5rem" }} />
          <span style={{ width: "12rem" }} />
          <span style={{ width: "5rem", marginLeft: "auto" }} />
        </div>
      ))}
    </div>
  );
}
