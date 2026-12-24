import { Link, useLocation, useNavigate } from "react-router";

import type { components } from "../lib/api/schema";
import { thumbnailUrl } from "../lib/image";
import { formatDateTime, formatMoney } from "../lib/format";

import { ProductStatusBadge } from "./ProductStatusBadge";
import styles from "./ProductsTable.module.css";

type ProductRow = components["schemas"]["StaffProductList"];

export function ProductsTable({ products }: { products: ProductRow[] }) {
  const navigate = useNavigate();
  // The list's filters go along to the product page, so its back link returns to the same view.
  const state = { listSearch: useLocation().search };

  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">Proizvod</th>
          <th scope="col">Status</th>
          <th scope="col" className={styles.number}>
            Cena
          </th>
          <th scope="col" className={styles.number}>
            Varijante
          </th>
          <th scope="col" className={styles.number}>
            Na stanju
          </th>
          <th scope="col">Izmenjen</th>
        </tr>
      </thead>
      <tbody>
        {products.map((product) => {
          const thumb = thumbnailUrl(product.image ?? undefined, 40);
          return (
            // The whole row opens the product for a mouse; the name is the real link,
            // for the keyboard and for "open in a new tab".
            <tr key={product.id} onClick={() => navigate(product.id, { state })} className={styles.row}>
              <td className={styles.product}>
                {thumb ? <img src={thumb} alt="" className={styles.thumb} /> : <span className={styles.thumb} />}
                <span>
                  <Link
                    to={product.id}
                    state={state}
                    onClick={(event) => event.stopPropagation()}
                    className={styles.name}
                  >
                    {product.name}
                  </Link>
                  <span className={styles.category}>{product.category?.name ?? "Bez kategorije"}</span>
                </span>
              </td>
              <td className={styles.status}>
                <ProductStatusBadge status={product.status ?? "draft"} />
              </td>
              <td className={`${styles.number} ${styles.price}`}>{priceText(product.min_price, product.max_price)}</td>
              <td className={`${styles.number} ${styles.variants}`}>{product.variant_count}</td>
              <td className={`${styles.number} ${styles.stock}`}>
                {product.variant_count === 0 ? (
                  <span className={styles.muted}>—</span>
                ) : product.available_stock > 0 ? (
                  <>
                    {product.available_stock}
                    {/* The column heading says it on a wide screen; on a phone there's none. */}
                    <span className={styles.unit}> na stanju</span>
                  </>
                ) : (
                  <span className={styles.soldOut}>Rasprodato</span>
                )}
              </td>
              <td className={styles.updated}>{formatDateTime(product.updated_at)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * "1.990,00 RSD", or a range when the variants cost differently. Prices are of active
 * variants only; a product with none (a new draft) has no price yet.
 */
function priceText(min: string | null, max: string | null) {
  if (min === null || max === null) return "—";
  return min === max ? formatMoney(min) : `${formatMoney(min)} – ${formatMoney(max)}`;
}

/** Grey rows the height of real ones, while the first page loads. */
export function ProductsTableSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje proizvoda" className={styles.skeleton}>
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <span className={styles.skeletonThumb} />
          <span style={{ width: "14rem" }} />
          <span style={{ width: "5rem" }} />
          <span style={{ width: "6rem", marginLeft: "auto" }} />
        </div>
      ))}
    </div>
  );
}
