import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { useCan } from "../auth/staff";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import { formatDateTime, formatMoney } from "../lib/format";
import { thumbnailUrl } from "../lib/image";
import { variantText } from "../orders/details";

import { stateText } from "./navigation";
import styles from "./ProductPage.module.css";
import { ProductStatusBadge } from "./ProductStatusBadge";
import { useProduct, type ProductDetail, type Variant } from "./queries";
import { StockDialog, type StockKind } from "./StockDialog";
import { StockHistory } from "./StockHistory";
import { ThresholdDialog } from "./ThresholdDialog";
import { VariantDialog } from "./VariantDialog";

const PHOTO_SIZE = 64;

/** One product: its variants and their stock, with receiving and counting, and a link to edit the rest. */
export function ProductPage() {
  const { productId = "" } = useParams();
  const product = useProduct(productId);

  return (
    <>
      <BackLink />
      {product.isPending ? (
        <ProductSkeleton />
      ) : product.isError ? (
        <ProductError error={product.error} onRetry={() => void product.refetch()} />
      ) : (
        // key: a message about one product doesn't carry over to the next.
        <ProductDetails key={productId} product={product.data} />
      )}
    </>
  );
}

/** Back to the list, with the filters it had (the list passes them along). */
function BackLink() {
  const listSearch = stateText(useLocation().state, "listSearch");
  return (
    <Link to={{ pathname: "/proizvodi", search: listSearch }} className={styles.back}>
      ← Proizvodi
    </Link>
  );
}

/** "Zapremina: 30 ml", or the plain name for a product's only, attribute-less variant. */
function variantLabel(variant: Variant) {
  return variantText(variant.attributes) || "Osnovna varijanta";
}

function ProductDetails({ product }: { product: ProductDetail }) {
  const can = useCan();
  const location = useLocation();
  const navigate = useNavigate();
  const listSearch = stateText(location.state, "listSearch");
  // The edit page sends its result along ("Izmene su sačuvane.").
  const [message, setMessage] = useState(() => stateText(location.state, "message"));

  // Take the message out of the history entry once shown, or a reload would show it again.
  useEffect(() => {
    if (stateText(location.state, "message")) {
      void navigate(location, { replace: true, state: { listSearch } });
    }
  }, [location, navigate, listSearch]);

  return (
    <>
      <PageHeader title={product.name}>
        {can("catalog.change_product") && (
          <Link to="izmena" state={{ listSearch }} className="button">
            Izmeni
          </Link>
        )}
      </PageHeader>
      <p className={styles.summary}>
        <ProductStatusBadge status={product.status ?? "draft"} />
        <span>{product.category?.name ?? "Bez kategorije"}</span>
      </p>
      {/* Always on the page, so screen readers announce the text when it appears. */}
      <p role="status" className={message ? styles.result : undefined}>
        {message}
      </p>

      {/* The variants across the whole width: their table has the most columns. */}
      <div className={styles.variants}>
        <Variants product={product} onMessage={setMessage} />
      </div>

      <div className={styles.layout}>
        <div className={styles.main}>
          <Panel title="Opis">
            {product.description ? (
              <p className={styles.description}>{product.description}</p>
            ) : (
              <p className={styles.muted}>Opis nije unet.</p>
            )}
          </Panel>
        </div>

        <div className={styles.side}>
          <Panel title="Podaci">
            <Facts product={product} />
          </Panel>
          <Panel title="Fotografije">
            <Photos product={product} />
          </Panel>
          <Panel title="Pretraživači">
            <dl className={styles.facts}>
              <dt>Naslov</dt>
              <dd>{product.meta_title || <span className={styles.muted}>Isti kao naziv</span>}</dd>
              <dt>Opis</dt>
              <dd>{product.meta_description || <span className={styles.muted}>Nije unet</span>}</dd>
            </dl>
          </Panel>
        </div>
      </div>
    </>
  );
}

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Which dialog is open. By variant id, so it always gets the variant as it is now (after a reload), not a copy. */
type OpenDialog = { kind: StockKind | "history" | "edit" | "threshold"; variantId: string } | { kind: "add" } | null;

/**
 * Each variant with its three stock numbers. "Na polici" is what's physically there;
 * "Rezervisano" is promised to orders not yet shipped; "Dostupno" (shelf minus reserved)
 * is what the shop can still sell. Buttons only for roles that may use them: the catalog
 * adds and edits variants, the warehouse changes stock and the low-stock limit.
 */
function Variants({ product, onMessage }: { product: ProductDetail; onMessage: (text: string) => void }) {
  const can = useCan();
  const canAdd = can("catalog.add_productvariant");
  const canEdit = can("catalog.change_productvariant");
  const canChangeStock = can("catalog.change_inventory");
  const canSeeHistory = can("catalog.view_stockmovement");
  const hasActions = canEdit || canChangeStock || canSeeHistory;
  const [open, setOpen] = useState<OpenDialog>(null);
  const openVariant = open && "variantId" in open ? product.variants.find((v) => v.id === open.variantId) : undefined;
  const close = () => setOpen(null);

  const addButton = canAdd && (
    <button type="button" className="button button-small" onClick={() => setOpen({ kind: "add" })}>
      Dodaj varijantu
    </button>
  );

  return (
    <Panel title="Varijante" action={addButton}>
      {product.variants.length === 0 ? (
        <p className={styles.muted}>Ovaj proizvod još nema varijanti.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Varijanta</th>
              <th scope="col" className={styles.number}>
                Cena
              </th>
              <th scope="col" className={styles.number}>
                Na polici
              </th>
              <th scope="col" className={styles.number}>
                Rezervisano
              </th>
              <th scope="col" className={styles.number}>
                Dostupno
              </th>
              {hasActions && (
                <th scope="col">
                  <span className={styles.visuallyHidden}>Radnje</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {product.variants.map((variant) => (
              <tr key={variant.id} className={variant.is_active === false ? styles.inactive : undefined}>
                <td className={styles.variant}>
                  <span className={styles.variantName}>{variantLabel(variant)}</span>
                  <span className={styles.muted}>
                    šifra {variant.sku}
                    {variant.is_active === false && <span className={styles.tag}>Neaktivna</span>}
                  </span>
                </td>
                <td className={`${styles.number} ${styles.price}`}>
                  {formatMoney(variant.price)}
                  {variant.compare_at_price && (
                    <s className={styles.oldPrice}>{formatMoney(variant.compare_at_price)}</s>
                  )}
                </td>
                <td className={styles.number} data-label="Na polici">
                  {variant.quantity}
                </td>
                <td className={styles.number} data-label="Rezervisano">
                  {variant.reserved_quantity}
                </td>
                <td className={styles.number} data-label="Dostupno">
                  <Available variant={variant} />
                  <Threshold
                    variant={variant}
                    onEdit={canChangeStock ? () => setOpen({ kind: "threshold", variantId: variant.id }) : undefined}
                  />
                </td>
                {hasActions && (
                  <td className={styles.actions}>
                    {canEdit && (
                      <button
                        type="button"
                        className="button button-small"
                        aria-label={`Izmeni varijantu ${variant.sku}`}
                        onClick={() => setOpen({ kind: "edit", variantId: variant.id })}
                      >
                        Izmeni
                      </button>
                    )}
                    {canChangeStock && (
                      <>
                        <button
                          type="button"
                          className="button button-small"
                          onClick={() => setOpen({ kind: "receive", variantId: variant.id })}
                        >
                          Prijem robe
                        </button>
                        <button
                          type="button"
                          className="button button-small"
                          onClick={() => setOpen({ kind: "adjust", variantId: variant.id })}
                        >
                          Popis
                        </button>
                      </>
                    )}
                    {canSeeHistory && (
                      <button
                        type="button"
                        className="button button-small"
                        onClick={() => setOpen({ kind: "history", variantId: variant.id })}
                      >
                        Istorija
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {open?.kind === "add" && (
        <VariantDialog
          productId={product.id}
          variant={null}
          canSetStock={canChangeStock}
          onClose={close}
          onDone={onMessage}
        />
      )}
      {open?.kind === "edit" && openVariant && (
        <VariantDialog
          productId={product.id}
          variant={openVariant}
          canSetStock={false}
          onClose={close}
          onDone={onMessage}
        />
      )}
      {open?.kind === "threshold" && openVariant && (
        <ThresholdDialog
          productId={product.id}
          variant={openVariant}
          label={variantLabel(openVariant)}
          onClose={close}
          onDone={onMessage}
        />
      )}
      {open?.kind === "history" && openVariant && (
        <StockHistory variant={openVariant} label={variantLabel(openVariant)} onClose={close} />
      )}
      {(open?.kind === "receive" || open?.kind === "adjust") && openVariant && (
        <StockDialog
          productId={product.id}
          variant={openVariant}
          kind={open.kind}
          label={variantLabel(openVariant)}
          onClose={close}
          onDone={onMessage}
        />
      )}
    </Panel>
  );
}

/** The sellable number, flagged when it's at or under the threshold where staff should reorder. */
function Available({ variant }: { variant: Variant }) {
  if (variant.available <= 0) return <span className={styles.soldOut}>Rasprodato</span>;
  const low = variant.low_stock_threshold !== null && variant.available <= variant.low_stock_threshold;
  return (
    <span className={low ? styles.low : undefined}>
      {variant.available}
      {low && <span className={styles.lowLabel}> malo</span>}
    </span>
  );
}

/** "upozorenje na 5" under the number: a button for the warehouse, plain text for the rest. */
function Threshold({ variant, onEdit }: { variant: Variant; onEdit?: () => void }) {
  if (variant.low_stock_threshold === null) return null;
  const text =
    variant.low_stock_threshold === 0 ? "upozorenje kad nestane" : `upozorenje na ${variant.low_stock_threshold}`;
  if (!onEdit) return <span className={styles.threshold}>{text}</span>;
  return (
    <button
      type="button"
      className={`${styles.threshold} ${styles.thresholdButton}`}
      aria-label={`Promeni upozorenje za ${variant.sku} (sada ${variant.low_stock_threshold})`}
      onClick={onEdit}
    >
      {text}
    </button>
  );
}

function Facts({ product }: { product: ProductDetail }) {
  // The product's own properties ("Tip kože", "Ključni sastojci"), each as its own line.
  const attributes =
    typeof product.attributes === "object" && product.attributes !== null
      ? Object.entries(product.attributes as Record<string, unknown>)
      : [];
  return (
    <dl className={styles.facts}>
      <dt>Kategorija</dt>
      <dd>{product.category?.name ?? <span className={styles.muted}>Bez kategorije</span>}</dd>
      <dt>Adresa u prodavnici</dt>
      <dd className={styles.slug}>{product.slug}</dd>
      {attributes.map(([name, value]) => (
        <Fragment key={name}>
          <dt>{name}</dt>
          <dd>{String(value)}</dd>
        </Fragment>
      ))}
      <dt>Napravljen</dt>
      <dd>{formatDateTime(product.created_at)}</dd>
      <dt>Poslednja izmena</dt>
      <dd>{formatDateTime(product.updated_at)}</dd>
    </dl>
  );
}

function Photos({ product }: { product: ProductDetail }) {
  if (product.images.length === 0) return <p className={styles.muted}>Nema fotografija.</p>;
  return (
    <ul className={styles.photos}>
      {product.images.map((image) => {
        const url = thumbnailUrl(image.public_id ?? undefined, PHOTO_SIZE);
        return (
          <li key={image.id}>
            {url ? (
              <img
                src={url}
                alt={image.alt_text || product.name}
                width={PHOTO_SIZE}
                height={PHOTO_SIZE}
                className={styles.photo}
              />
            ) : (
              <span className={styles.photo} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ProductError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  // A link to a product that doesn't exist, or an address that isn't a product id at all.
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <>
      <PageHeader title="Proizvod" />
      <div className={styles.error}>
        {missing ? (
          <p>Ovaj proizvod ne postoji. Potražite ga u listi proizvoda.</p>
        ) : (
          <>
            <p>Proizvod nije učitan. Proverite vezu i pokušajte ponovo.</p>
            <button type="button" className="button" onClick={onRetry}>
              Pokušaj ponovo
            </button>
          </>
        )}
      </div>
    </>
  );
}

/** The page's shape while it loads, so nothing jumps when the product arrives. */
function ProductSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje proizvoda">
      <span className={styles.bone} style={{ width: "18rem", height: "1.75rem", marginBottom: "1.5rem" }} />
      <div className={styles.variants}>
        <section className={styles.panel}>
          {[1, 2].map((row) => (
            <span key={row} className={styles.bone} style={{ width: `${30 - row * 6}rem` }} />
          ))}
        </section>
      </div>
      <div className={styles.layout}>
        <div className={styles.main}>
          <section className={styles.panel}>
            <span className={styles.bone} style={{ width: "20rem" }} />
          </section>
        </div>
        <div className={styles.side}>
          <section className={styles.panel}>
            <span className={styles.bone} style={{ width: "12rem" }} />
            <span className={styles.bone} style={{ width: "9rem" }} />
          </section>
        </div>
      </div>
    </div>
  );
}
