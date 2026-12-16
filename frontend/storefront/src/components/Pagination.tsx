import Link from "next/link";

import styles from "./Pagination.module.css";

type Props = {
  page: number; // the page being shown, starting at 1
  pageCount: number;
  basePath: string; // the listing's address without ?page, e.g. "/kategorija/nega-lica"
  keep?: Record<string, string>; // other parts of the address every link keeps, e.g. { sort: "cena-rastuce" }
};

/**
 * Page links under a product listing: previous, numbers, next. Plain links (?page=2), so
 * they work without JavaScript and search engines can follow them. Page 1 is the
 * address without ?page, so the same page doesn't exist under two addresses.
 * `keep` carries the sort along, so page 2 is page 2 of the same order.
 */
export function Pagination({ page, pageCount, basePath, keep = {} }: Props) {
  if (pageCount <= 1) {
    return null;
  }

  const href = (n: number) => {
    const query = new URLSearchParams(keep);
    if (n > 1) query.set("page", String(n));
    return query.size > 0 ? `${basePath}?${query}` : basePath;
  };

  return (
    <nav className={styles.pagination} aria-label="Stranice">
      {page > 1 ? (
        <Link href={href(page - 1)} className={styles.step}>
          Prethodna
        </Link>
      ) : (
        <span className={styles.step} aria-hidden="true" />
      )}

      <ol className={styles.numbers}>
        {pageNumbers(page, pageCount).map((n, i) =>
          n === null ? (
            <li key={`gap-${i}`} className={styles.gap} aria-hidden="true">
              …
            </li>
          ) : (
            <li key={n}>
              <Link
                href={href(n)}
                className={styles.number}
                aria-current={n === page ? "page" : undefined}
                aria-label={`Strana ${n}`}
              >
                {n}
              </Link>
            </li>
          ),
        )}
      </ol>

      {page < pageCount ? (
        <Link href={href(page + 1)} className={styles.step}>
          Sledeća
        </Link>
      ) : (
        <span className={styles.step} aria-hidden="true" />
      )}
    </nav>
  );
}

/**
 * Which numbers to show: the first and last page, and the pages next to the current one.
 * null marks a gap ("…"). Page 6 of 12 gives 1 … 5 6 7 … 12.
 */
function pageNumbers(page: number, pageCount: number): (number | null)[] {
  const shown = [...new Set([1, page - 1, page, page + 1, pageCount])]
    .filter((n) => n >= 1 && n <= pageCount)
    .sort((a, b) => a - b);

  const result: (number | null)[] = [];
  for (const n of shown) {
    const previous = result.at(-1);
    if (typeof previous === "number" && n - previous > 1) {
      result.push(null);
    }
    result.push(n);
  }
  return result;
}
