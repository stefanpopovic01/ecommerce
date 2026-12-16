import Link from "next/link";

import type { components } from "@/lib/api/schema";

import { ProductCard } from "./ProductCard";
import styles from "./ProductRow.module.css";
import { Reveal } from "./Reveal";

type Product = components["schemas"]["ProductList"];

// How many cards fit beside each other on desktop; more would wrap onto a second line.
// "side" gives the heading a column of its own, so one card fewer fits.
const MAX_CARDS = { row: 4, side: 3 };

type Props = {
  id: string; // for the heading, so the section can point to it (aria-labelledby)
  title: string;
  description?: string;
  products: Product[];
  layout?: "row" | "side"; // "side": the heading in a column left of the cards (desktop only)
  href?: string; // the full listing, for "Pogledaj sve"
  total?: number; // how many products the full listing has (the API's count)
};

/**
 * A heading and up to four product cards side by side (a swipeable row on phones), or with
 * layout="side", the heading beside three cards.
 * Only shows what it's given: each home section fetches its own products and passes them here.
 * With href and total, a "Pogledaj sve" link appears when there's more than the row shows.
 */
export function ProductRow({ id, title, description, products, layout = "row", href, total = 0 }: Props) {
  const maxCards = MAX_CARDS[layout];
  const hasMore = href !== undefined && total > maxCards;

  return (
    <Reveal>
      <section className={`page-width ${styles.section} ${layout === "side" ? styles.side : ""}`} aria-labelledby={id}>
        <h2 id={id} className={styles.title}>
          {title}
        </h2>
        {description && <p className={styles.description}>{description}</p>}

        {hasMore && (
          // Every row has one of these; the label says which row it belongs to, for
          // screen readers that list a page's links out of context.
          <Link href={href} className={styles.more} aria-label={`Pogledaj sve: ${title}`}>
            Pogledaj sve
          </Link>
        )}

        <ul className={styles.row}>
          {products.slice(0, maxCards).map((product) => (
            <li key={product.id} data-reveal-item>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      </section>
    </Reveal>
  );
}
