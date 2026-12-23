import { formatMoney, formatOrderCount } from "../lib/format";
import { BlockError } from "./BlockError";
import { useOrderStats } from "./queries";

import blocks from "./blocks.module.css";
import styles from "./OrderFigures.module.css";

/**
 * The headline numbers. "Vrednost porudžbina" is what was ordered (cancelled and returned
 * orders left out), not income: a pending order counts before anyone has paid. The cash
 * with couriers is a different thing, so it stands in its own block.
 */
export function OrderFigures() {
  const stats = useOrderStats();

  if (stats.isPending) return <FiguresSkeleton />;
  if (stats.isError) {
    return (
      <div className={styles.figures}>
        <section className={blocks.panel}>
          <BlockError message="Brojke trenutno nisu učitane." onRetry={() => void stats.refetch()} />
        </section>
      </div>
    );
  }

  const { today, last_7_days, this_month, with_couriers } = stats.data;
  return (
    <div className={styles.figures}>
      <section className={blocks.panel} aria-labelledby="value-heading">
        <h2 id="value-heading">Vrednost porudžbina</h2>
        <dl className={styles.tiles}>
          <Tile label="Danas" figures={today} />
          <Tile label="Poslednjih 7 dana" figures={last_7_days} />
          <Tile label="Ovaj mesec" figures={this_month} />
        </dl>
      </section>
      <section className={blocks.panel} aria-labelledby="couriers-heading">
        <h2 id="couriers-heading">Kod kurira</h2>
        <dl className={styles.tiles}>
          <Tile label="Pouzećem, još nije uplaćeno" figures={with_couriers} />
        </dl>
      </section>
    </div>
  );
}

function Tile({ label, figures }: { label: string; figures: { orders: number; value: string } }) {
  return (
    <div className={styles.tile}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.value}>{formatMoney(figures.value)}</dd>
      <dd className={styles.count}>{formatOrderCount(figures.orders)}</dd>
    </div>
  );
}

function FiguresSkeleton() {
  return (
    <div className={styles.figures} aria-busy="true" aria-label="Učitavanje brojki">
      {[3, 1].map((tiles) => (
        <div key={tiles} className={blocks.panel}>
          <span className={blocks.bone} style={{ width: "9rem" }} />
          <div className={styles.tiles}>
            {Array.from({ length: tiles }, (_, index) => (
              <div key={index} className={styles.tile}>
                <span className={blocks.bone} style={{ width: "5rem" }} />
                <span className={blocks.bone} style={{ width: "8rem", height: "1.75rem" }} />
                <span className={blocks.bone} style={{ width: "6rem" }} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
