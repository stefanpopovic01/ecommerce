import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { useCan } from "../auth/staff";
import list from "../components/ListPage.module.css";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import { formatProductCount } from "../lib/format";
import { moved } from "../lib/order";
import { useMoveFocus } from "../lib/useMoveFocus";
import productStyles from "../products/ProductPage.module.css";
import { stateText } from "../products/navigation";

import { CollectionDialog } from "./CollectionDialog";
import styles from "./Collections.module.css";
import { HOME_ROWS, shownOnHome } from "./home";
import { useCollections, useReorderCollections, type Collection } from "./queries";

type Step = -1 | 1;

/**
 * Kolekcije: every collection in the shop's order, which decides the home page's rows.
 * Each opens its own page, where its products are chosen.
 */
export function CollectionsPage() {
  const can = useCan();
  const location = useLocation();
  const navigate = useNavigate();
  const collections = useCollections();
  const reorder = useReorderCollections();
  const focusMoved = useMoveFocus(collections.data);
  const [adding, setAdding] = useState(false);
  // A deleted collection's page sends its result here ("Kolekcija … je obrisana.").
  const [message, setMessage] = useState(() => stateText(location.state, "message"));

  // Take the message out of the history entry once shown, or a reload would show it again.
  useEffect(() => {
    if (stateText(location.state, "message")) void navigate(location, { replace: true, state: null });
  }, [location, navigate]);

  const all = collections.data ?? [];
  const onHome = shownOnHome(all);
  const canChange = can("catalog.change_collection");

  function move(collection: Collection, step: Step) {
    setMessage("");
    const ids = moved(
      all.map((item) => item.id),
      collection.id,
      step,
    );
    reorder.mutate(ids, {
      onSuccess: () => {
        focusMoved(collection.id, step);
        setMessage(`„${collection.name}” je pomerena ${step < 0 ? "gore" : "dole"}.`);
      },
    });
  }

  return (
    <>
      <PageHeader title="Kolekcije">
        {can("catalog.add_collection") && (
          <button type="button" className="button button-primary" onClick={() => setAdding(true)}>
            Nova kolekcija
          </button>
        )}
      </PageHeader>
      <p className={styles.note}>
        Na početnoj strani prodavnice prikazuju se prve {HOME_ROWS} aktivne kolekcije označene za početnu, ovim redom.
        Promene se u prodavnici vide za oko minut.
      </p>

      {/* Always on the page, so screen readers announce the text when it appears. */}
      <p role="status" className={message ? productStyles.result : undefined}>
        {message}
      </p>
      {reorder.error && (
        <p className={`form-error ${styles.inlineError}`} role="alert">
          {reorder.error instanceof ApiError && reorder.error.status === 400
            ? "Neko je u međuvremenu dodao ili obrisao kolekciju. Lista je osvežena, pokušajte ponovo."
            : "Redosled nije sačuvan. Proverite vezu i pokušajte ponovo."}
        </p>
      )}

      {collections.isPending ? (
        <ListSkeleton />
      ) : collections.isError ? (
        <div className={list.empty} role="alert">
          <p>Kolekcije trenutno ne mogu da se učitaju.</p>
          <button type="button" className="button" onClick={() => void collections.refetch()}>
            Pokušaj ponovo
          </button>
        </div>
      ) : all.length === 0 ? (
        <div className={list.empty}>
          <p>Još nema kolekcija. Kolekcija je izbor proizvoda, na primer „Pokloni za nju” ili „Letnja nega”.</p>
        </div>
      ) : (
        <ul className={styles.list}>
          {all.map((collection, index) => (
            <li key={collection.id} className={styles.collectionRow}>
              <div className={styles.name}>
                <Link to={collection.id} className={styles.nameLink}>
                  {collection.name}
                </Link>
                <span className={styles.slug}>/kolekcija/{collection.slug}</span>
              </div>

              <div className={styles.marks}>
                {collection.is_active ? (
                  <span className={`${styles.mark} ${styles.active}`}>Aktivna</span>
                ) : (
                  <span className={styles.mark}>Skrivena</span>
                )}
                {onHome.has(collection.id) ? (
                  <span className={`${styles.mark} ${styles.home}`}>Na početnoj</span>
                ) : (
                  collection.show_on_home && (
                    <span className={`${styles.mark} ${styles.homeMissed}`}>
                      {collection.is_active
                        ? `Na početnoj, ali ne staje (prikazuju se prve ${HOME_ROWS})`
                        : "Na početnoj, ali je skrivena"}
                    </span>
                  )
                )}
              </div>

              <div className={styles.count}>
                {collection.product_count > 0 ? (
                  formatProductCount(collection.product_count)
                ) : (
                  <span className={styles.muted}>Bez proizvoda</span>
                )}
              </div>

              {canChange && all.length > 1 && (
                <div className={styles.moves}>
                  <button
                    type="button"
                    className="button button-small"
                    data-move={`${collection.id}:-1`}
                    aria-label={`Pomeri „${collection.name}” gore`}
                    disabled={index === 0 || reorder.isPending}
                    onClick={() => move(collection, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="button button-small"
                    data-move={`${collection.id}:1`}
                    aria-label={`Pomeri „${collection.name}” dole`}
                    disabled={index === all.length - 1 || reorder.isPending}
                    onClick={() => move(collection, 1)}
                  >
                    ↓
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <CollectionDialog
          collection={null}
          collections={all}
          onClose={() => setAdding(false)}
          onDone={(created, text) => void navigate(created.id, { state: { message: text } })}
        />
      )}
    </>
  );
}

/** The list's shape while it loads. */
function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje kolekcija" className={styles.skeleton}>
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <span style={{ width: "12rem" }} />
          <span style={{ width: "5rem", marginLeft: "auto" }} />
          <span style={{ width: "5rem" }} />
        </div>
      ))}
    </div>
  );
}
