import type { FormEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router";

import { useCan } from "../auth/staff";
import styles from "../components/ListPage.module.css";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";

import { categoryOptions } from "./categories";
import { hasFilters, readFilters, SORTS, writeFilters, type ProductFilters, type StockFilter } from "./filters";
import { STATUS_TABS } from "./labels";
import { ProductsTable, ProductsTableSkeleton } from "./ProductsTable";
import { useCategories, useProducts } from "./queries";

const PAGE_SIZE = 25; // the API's PAGE_SIZE (backend/core/settings.py)
const NO_FILTERS = { search: "", category: "", stock: "" } as const;

export function ProductsPage() {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const products = useProducts(filters);
  const categories = useCategories();
  const can = useCan();
  const listSearch = useLocation().search; // so "← Proizvodi" on the new page comes back to these filters

  /** Change some filters; any change but the page itself goes back to page 1. */
  function update(changes: Partial<ProductFilters>) {
    const page = "page" in changes ? (changes.page ?? 1) : 1;
    setParams(writeFilters({ ...filters, ...changes, page }));
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const search = String(new FormData(event.currentTarget).get("pretraga") ?? "").trim();
    update({ search });
  }

  // The tab links keep the other filters, so switching tabs doesn't lose a search.
  const tabHref = (status: ProductFilters["status"]) => `?${writeFilters({ ...filters, status, page: 1 })}`;
  const pages = products.data ? Math.max(1, Math.ceil(products.data.count / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader title="Proizvodi">
        {can("catalog.add_product") && (
          <Link to="novi" state={{ listSearch }} className="button button-primary">
            Novi proizvod
          </Link>
        )}
      </PageHeader>

      <nav aria-label="Status proizvoda" className={styles.tabs}>
        <Link to={tabHref(null)} className={styles.tab} aria-current={filters.status === null ? "page" : undefined}>
          Svi
        </Link>
        {STATUS_TABS.map((tab) => (
          <Link
            key={tab.status}
            to={tabHref(tab.status)}
            className={styles.tab}
            aria-current={filters.status === tab.status ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <div className={styles.filters}>
        {/* key: when the address changes (back button, "Poništi filtere"), the box shows it. */}
        <form role="search" onSubmit={onSearch} className={styles.search} key={filters.search}>
          <label className="field">
            Pretraga
            <input
              name="pretraga"
              type="search"
              defaultValue={filters.search}
              placeholder="Naziv ili šifra varijante"
              className="input"
            />
          </label>
          <button type="submit" className="button">
            Traži
          </button>
        </form>
        <label className="field">
          Kategorija
          <select
            value={filters.category}
            onChange={(event) => update({ category: event.target.value })}
            className="input"
          >
            <option value="">Sve kategorije</option>
            {categoryOptions(categories.data ?? []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Zalihe
          <select
            value={filters.stock}
            onChange={(event) => update({ stock: event.target.value as StockFilter })}
            className="input"
          >
            <option value="">Sve</option>
            <option value="na-stanju">Na stanju</option>
            <option value="rasprodato">Rasprodato</option>
          </select>
        </label>
        <label className="field">
          Redosled
          <select value={filters.sort} onChange={(event) => update({ sort: event.target.value })} className="input">
            {SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {hasFilters(filters) && (
          <button type="button" className={styles.reset} onClick={() => update(NO_FILTERS)}>
            Poništi filtere
          </button>
        )}
      </div>

      {products.isPending ? (
        <ProductsTableSkeleton />
      ) : products.isError ? (
        <ListError
          error={products.error}
          onRetry={() => void products.refetch()}
          onFirstPage={() => update({ page: 1 })}
        />
      ) : products.data.results.length === 0 ? (
        <div className={styles.empty}>
          <p>Nema proizvoda u ovom prikazu.</p>
          {hasFilters(filters) && (
            <button type="button" className="button" onClick={() => update(NO_FILTERS)}>
              Poništi filtere
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Dimmed while the next page or filter loads, so it's clear these rows are the old ones. */}
          <div className={products.isPlaceholderData ? styles.stale : undefined}>
            <ProductsTable products={products.data.results} />
          </div>
          {pages > 1 && (
            <nav aria-label="Strane" className={styles.pager}>
              <button
                type="button"
                className="button"
                disabled={filters.page <= 1}
                onClick={() => update({ page: filters.page - 1 })}
              >
                Prethodna
              </button>
              <span>
                Strana {filters.page} od {pages}
              </span>
              <button
                type="button"
                className="button"
                disabled={filters.page >= pages}
                onClick={() => update({ page: filters.page + 1 })}
              >
                Sledeća
              </button>
            </nav>
          )}
        </>
      )}
    </>
  );
}

function ListError({ error, onRetry, onFirstPage }: { error: Error; onRetry: () => void; onFirstPage: () => void }) {
  // 404 on a list means the page number is past the end: not an error worth retrying.
  if (error instanceof ApiError && error.status === 404) {
    return (
      <div className={styles.empty}>
        <p>Ova strana više ne postoji.</p>
        <button type="button" className="button" onClick={onFirstPage}>
          Na prvu stranu
        </button>
      </div>
    );
  }
  return (
    <div className={styles.empty} role="alert">
      <p>Proizvodi trenutno ne mogu da se učitaju.</p>
      <button type="button" className="button" onClick={onRetry}>
        Pokušaj ponovo
      </button>
    </div>
  );
}
