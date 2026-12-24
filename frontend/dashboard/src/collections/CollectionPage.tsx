import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { useCan } from "../auth/staff";
import { Modal } from "../components/Modal";
import modalStyles from "../components/Modal.module.css";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import { formatProductCount } from "../lib/format";
import { thumbnailUrl } from "../lib/image";
import { moved } from "../lib/order";
import { useMoveFocus } from "../lib/useMoveFocus";
import { stateText } from "../products/navigation";
import productStyles from "../products/ProductPage.module.css";
import { ProductStatusBadge } from "../products/ProductStatusBadge";

import { CollectionDialog } from "./CollectionDialog";
import styles from "./Collections.module.css";
import { HOME_ROWS, shownOnHome } from "./home";
import {
  useCollection,
  useCollectionProducts,
  useCollections,
  useDeleteCollection,
  useProductSearch,
  useSetCollectionProducts,
  type Collection,
  type CollectionItem,
} from "./queries";

const THUMB_SIZE = 40;

/** One collection: its details, its products in the shop's order, and adding more. */
export function CollectionPage() {
  const { collectionId = "" } = useParams();
  const collection = useCollection(collectionId);

  return (
    <>
      <Link to="/kolekcije" className={productStyles.back}>
        ← Kolekcije
      </Link>
      {collection.isPending ? (
        <PageSkeleton />
      ) : collection.isError ? (
        <div className={productStyles.panel} role="alert">
          <p>
            {collection.error instanceof ApiError && collection.error.status === 404
              ? "Ova kolekcija ne postoji. Možda je obrisana."
              : "Kolekcija trenutno ne može da se učita."}
          </p>
          {!(collection.error instanceof ApiError && collection.error.status === 404) && (
            <button type="button" className="button" onClick={() => void collection.refetch()}>
              Pokušaj ponovo
            </button>
          )}
        </div>
      ) : (
        // key: a message about one collection doesn't carry over to the next.
        <CollectionDetails key={collectionId} collection={collection.data} />
      )}
    </>
  );
}

function CollectionDetails({ collection }: { collection: Collection }) {
  const can = useCan();
  const location = useLocation();
  const navigate = useNavigate();
  const all = useCollections();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  // A new collection arrives here with "… je dodata. Dodajte joj proizvode."
  const [message, setMessage] = useState(() => stateText(location.state, "message"));

  // Take the message out of the history entry once shown, or a reload would show it again.
  useEffect(() => {
    if (stateText(location.state, "message")) void navigate(location, { replace: true, state: null });
  }, [location, navigate]);

  const canChange = can("catalog.change_collection");
  const onHome = all.data ? shownOnHome(all.data).has(collection.id) : false;

  return (
    <>
      <PageHeader title={collection.name}>
        {canChange && (
          <button type="button" className="button" onClick={() => setDialog("edit")}>
            Izmeni
          </button>
        )}
        {can("catalog.delete_collection") && (
          <button type="button" className="button button-danger" onClick={() => setDialog("delete")}>
            Obriši
          </button>
        )}
      </PageHeader>
      <p className={productStyles.summary}>
        {collection.is_active ? (
          <span className={`${styles.mark} ${styles.active}`}>Aktivna</span>
        ) : (
          <span className={styles.mark}>Skrivena</span>
        )}
        {onHome && <span className={`${styles.mark} ${styles.home}`}>Na početnoj</span>}
        <span>{formatProductCount(collection.product_count)}</span>
      </p>

      {/* Always on the page, so screen readers announce the text when it appears. */}
      <p role="status" className={message ? productStyles.result : undefined}>
        {message}
      </p>

      <div className={productStyles.layout}>
        <div className={productStyles.main}>
          <CollectionProducts collectionId={collection.id} canChange={canChange} onMessage={setMessage} />
        </div>
        <div className={productStyles.side}>
          <section className={productStyles.panel}>
            <h2>Podaci</h2>
            <dl className={productStyles.facts}>
              <dt>Adresa</dt>
              <dd>/kolekcija/{collection.slug}</dd>
              <dt>U prodavnici</dt>
              <dd>{collection.is_active ? "Prikazuje se" : "Skrivena: stranica ne postoji za kupce"}</dd>
              <dt>Početna strana</dt>
              <dd>
                {onHome
                  ? "Red proizvoda na početnoj"
                  : collection.show_on_home
                    ? collection.is_active
                      ? `Označena, ali ne staje: prikazuju se prve ${HOME_ROWS}. Pomerite je više na listi kolekcija.`
                      : "Označena, ali je kolekcija skrivena"
                    : "Ne prikazuje se"}
              </dd>
              <dt>Opis</dt>
              <dd className={productStyles.description}>
                {collection.description || <span className={productStyles.muted}>Nije unet</span>}
              </dd>
            </dl>
          </section>
        </div>
      </div>

      {dialog === "edit" && (
        <CollectionDialog
          collection={collection}
          collections={all.data ?? []}
          onClose={() => setDialog(null)}
          onDone={(_, text) => setMessage(text)}
        />
      )}
      {dialog === "delete" && (
        <DeleteDialog
          collection={collection}
          onClose={() => setDialog(null)}
          onDeleted={() =>
            void navigate("/kolekcije", { state: { message: `Kolekcija „${collection.name}” je obrisana.` } })
          }
        />
      )}
    </>
  );
}

/** The collection's products in the shop's order: move, remove, and add from a search. */
function CollectionProducts({
  collectionId,
  canChange,
  onMessage,
}: {
  collectionId: string;
  canChange: boolean;
  onMessage: (message: string) => void;
}) {
  const items = useCollectionProducts(collectionId);
  const save = useSetCollectionProducts(collectionId);
  const focusMoved = useMoveFocus(items.data);
  const heading = useRef<HTMLHeadingElement>(null);

  const list = items.data ?? [];
  const ids = list.map((item) => item.product.id);

  function send(next: string[], done: () => void) {
    onMessage("");
    save.mutate(next, { onSuccess: done });
  }

  function move(item: CollectionItem, step: -1 | 1) {
    send(moved(ids, item.product.id, step), () => {
      focusMoved(item.product.id, step);
      onMessage(`„${item.product.name}” je pomeren ${step < 0 ? "gore" : "dole"}.`);
    });
  }

  function remove(item: CollectionItem) {
    send(
      ids.filter((id) => id !== item.product.id),
      () => {
        // Its row is gone: focus goes to the list's heading, so the keyboard stays in this part of the page.
        heading.current?.focus();
        onMessage(`„${item.product.name}” je uklonjen iz kolekcije.`);
      },
    );
  }

  function add(productId: string, name: string) {
    send([...ids, productId], () => onMessage(`„${name}” je dodat na kraj kolekcije.`));
  }

  return (
    <>
      <section className={productStyles.panel} aria-labelledby="collection-products">
        <h2 id="collection-products" ref={heading} tabIndex={-1} className={styles.focusHeading}>
          Proizvodi u kolekciji
        </h2>
        {save.error && (
          <p className="form-error" role="alert">
            {save.error instanceof ApiError && save.error.status === 403
              ? "Vaša uloga ne dozvoljava ovu radnju."
              : save.error instanceof ApiError && save.error.status === 400
                ? "Neki proizvod je u međuvremenu obrisan. Lista je osvežena, pokušajte ponovo."
                : "Nije sačuvano. Proverite vezu i pokušajte ponovo."}
          </p>
        )}

        {items.isPending ? (
          <ItemsSkeleton />
        ) : items.isError ? (
          <div role="alert">
            <p>Proizvodi trenutno ne mogu da se učitaju.</p>
            <button type="button" className="button" onClick={() => void items.refetch()}>
              Pokušaj ponovo
            </button>
          </div>
        ) : list.length === 0 ? (
          <p className={productStyles.muted}>
            {canChange ? "Kolekcija još nema proizvoda. Dodajte ih pretragom ispod." : "Kolekcija još nema proizvoda."}
          </p>
        ) : (
          <ol className={styles.items}>
            {list.map((item, index) => (
              <li key={item.product.id} className={styles.item}>
                <ProductCell product={item.product} />
                {canChange && (
                  <div className={styles.itemActions}>
                    <span className={styles.itemMoves}>
                      <button
                        type="button"
                        className="button button-small"
                        data-move={`${item.product.id}:-1`}
                        aria-label={`Pomeri „${item.product.name}” gore`}
                        disabled={index === 0 || save.isPending}
                        onClick={() => move(item, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="button button-small"
                        data-move={`${item.product.id}:1`}
                        aria-label={`Pomeri „${item.product.name}” dole`}
                        disabled={index === list.length - 1 || save.isPending}
                        onClick={() => move(item, 1)}
                      >
                        ↓
                      </button>
                    </span>
                    <button
                      type="button"
                      className="button button-small"
                      aria-label={`Ukloni „${item.product.name}” iz kolekcije`}
                      disabled={save.isPending}
                      onClick={() => remove(item)}
                    >
                      Ukloni
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {canChange && items.data && <AddProducts inCollection={new Set(ids)} busy={save.isPending} onAdd={add} />}
    </>
  );
}

/** Search the products and add one at a time, to the end of the collection. */
function AddProducts({
  inCollection,
  busy,
  onAdd,
}: {
  inCollection: Set<string>;
  busy: boolean;
  onAdd: (productId: string, name: string) => void;
}) {
  const [search, setSearch] = useState("");
  const results = useProductSearch(search);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(String(new FormData(event.currentTarget).get("pretraga") ?? "").trim());
  }

  const found = results.data?.results ?? [];

  return (
    <section className={productStyles.panel} aria-labelledby="collection-add">
      <h2 id="collection-add">Dodaj proizvode</h2>
      <form role="search" onSubmit={onSubmit} className={styles.search}>
        <label className="field">
          Pretraga
          <input name="pretraga" type="search" placeholder="Naziv proizvoda ili šifra" className="input" />
        </label>
        <button type="submit" className="button">
          Traži
        </button>
      </form>

      {search === "" ? null : results.isPending ? (
        <p className={productStyles.muted}>Traženje…</p>
      ) : results.isError ? (
        <p className="form-error" role="alert">
          Pretraga trenutno ne radi. Pokušajte ponovo.
        </p>
      ) : found.length === 0 ? (
        <p className={productStyles.muted}>Nijedan proizvod ne odgovara pretrazi „{search}”.</p>
      ) : (
        <>
          <ul className={`${styles.items} ${results.isPlaceholderData ? styles.stale : ""}`}>
            {found.map((product) => {
              const added = inCollection.has(product.id);
              return (
                <li key={product.id} className={styles.item}>
                  <ProductCell product={product} />
                  <div className={styles.itemActions}>
                    {/* aria-disabled, not disabled: the button keeps focus after adding, so the
                        keyboard user isn't thrown back to the top of the page. */}
                    <button
                      type="button"
                      className="button button-small"
                      aria-disabled={added || busy}
                      aria-label={added ? `„${product.name}” je u kolekciji` : `Dodaj „${product.name}”`}
                      onClick={() => !added && !busy && onAdd(product.id, product.name)}
                    >
                      {added ? "U kolekciji" : "Dodaj"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {results.data && results.data.count > found.length && (
            <p className={productStyles.muted}>
              Prikazano prvih {found.length} od {results.data.count}. Suzite pretragu da nađete ostale.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** A product as both lists show it: photo, name (to its page) and, if the shop hides it, why. */
function ProductCell({
  product,
}: {
  product: { id: string; name: string; status?: CollectionItem["product"]["status"]; image?: string | null };
}) {
  const url = thumbnailUrl(product.image ?? undefined, THUMB_SIZE);
  const hidden = product.status !== undefined && product.status !== "active";
  return (
    <div className={styles.product}>
      {url ? <img src={url} alt="" className={styles.thumb} /> : <span className={styles.thumb} />}
      <span className={styles.productText}>
        <Link to={`/proizvodi/${product.id}`} className={styles.productLink}>
          {product.name}
        </Link>
        {hidden && (
          <span className={styles.hiddenNote}>
            <ProductStatusBadge status={product.status ?? "draft"} /> Ne vidi se u prodavnici
          </span>
        )}
      </span>
    </div>
  );
}

function DeleteDialog({
  collection,
  onClose,
  onDeleted,
}: {
  collection: Collection;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const remove = useDeleteCollection();

  return (
    <Modal ref={dialog} labelledBy="delete-collection-title" busy={remove.isPending} onClose={onClose}>
      <div className={modalStyles.form}>
        <h2 id="delete-collection-title">Obrisati kolekciju „{collection.name}”?</h2>
        <p>Proizvodi ostaju u prodavnici; nestaje samo ova kolekcija i njena stranica /kolekcija/{collection.slug}.</p>
        {remove.error && (
          <p className="form-error" role="alert">
            {remove.error instanceof ApiError && remove.error.status === 403
              ? "Vaša uloga ne dozvoljava ovu radnju."
              : remove.error instanceof ApiError && remove.error.status === 404
                ? "Ova kolekcija je već obrisana."
                : "Nije obrisano. Proverite vezu i pokušajte ponovo."}
          </p>
        )}
        <div className={modalStyles.buttons}>
          <button
            type="button"
            className="button"
            onClick={() => dialog.current?.close()}
            disabled={remove.isPending}
            autoFocus
          >
            Odustani
          </button>
          <button
            type="button"
            className="button button-danger-solid"
            disabled={remove.isPending}
            onClick={() => remove.mutate(collection.id, { onSuccess: onDeleted })}
          >
            {remove.isPending ? "Brisanje…" : "Obriši"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ItemsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje proizvoda" className={styles.itemsSkeleton}>
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <span style={{ width: "2.5rem", height: "2.5rem" }} />
          <span style={{ width: "14rem" }} />
        </div>
      ))}
    </div>
  );
}

/** The page's shape while the collection loads. */
function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje kolekcije">
      <div className={styles.skeletonRow}>
        <span style={{ width: "16rem", height: "1.75rem" }} />
      </div>
      <div className={productStyles.layout}>
        <div className={productStyles.panel}>
          <ItemsSkeleton />
        </div>
        <div className={productStyles.panel}>
          <div className={styles.skeletonRow}>
            <span style={{ width: "10rem" }} />
          </div>
        </div>
      </div>
    </div>
  );
}
