import { Link } from "react-router";

import { variantText } from "../orders/details";
import { BlockError } from "./BlockError";
import { useLowStock } from "./queries";

import blocks from "./blocks.module.css";
import styles from "./LowStock.module.css";

const SHOWN = 8;

/**
 * Variants at or below their reorder threshold, emptiest first. "Available" is what can
 * still be sold: on the shelf minus what's reserved for unshipped orders.
 */
export function LowStock() {
  const lowStock = useLowStock();
  const total = lowStock.data?.count ?? 0;

  return (
    <section className={blocks.panel} aria-labelledby="stock-heading">
      <div className={blocks.header}>
        <h2 id="stock-heading">Pri kraju</h2>
        {total > SHOWN && (
          <Link to="/zalihe?nivo=malo" className={blocks.link}>
            Sve zalihe ({total})
          </Link>
        )}
      </div>

      {lowStock.isPending ? (
        <div className={styles.rows} aria-busy="true" aria-label="Učitavanje zaliha">
          {[1, 2, 3].map((row) => (
            <span key={row} className={blocks.bone} style={{ width: `${20 - row * 3}rem` }} />
          ))}
        </div>
      ) : lowStock.isError ? (
        <BlockError message="Zalihe trenutno nisu učitane." onRetry={() => void lowStock.refetch()} />
      ) : total === 0 ? (
        <p className={blocks.muted}>Svih aktivnih proizvoda ima dovoljno na stanju.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Proizvod</th>
              <th scope="col">Šifra</th>
              <th scope="col">Dostupno</th>
              <th scope="col">Prag</th>
            </tr>
          </thead>
          <tbody>
            {lowStock.data.results.slice(0, SHOWN).map((variant) => (
              <tr key={variant.id}>
                <td>
                  <span className={styles.name}>{variant.product.name}</span>
                  {variantText(variant.attributes) && (
                    <span className={styles.variant}>{variantText(variant.attributes)}</span>
                  )}
                </td>
                <td className={styles.sku}>{variant.sku}</td>
                <td>
                  {variant.available > 0 ? variant.available : <span className={styles.soldOut}>Rasprodato</span>}
                </td>
                <td className={styles.threshold}>{variant.low_stock_threshold}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
