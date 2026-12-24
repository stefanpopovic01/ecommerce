import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";

import { hasFilters, readFilters, writeFilters, type OrderFilters } from "./filters";
import { STATUS_TABS } from "./labels";
import styles from "../components/ListPage.module.css";
import { OrdersTable, OrdersTableSkeleton } from "./OrdersTable";
import { useOrders, useOrderSummary } from "./queries";

const PAGE_SIZE = 25; // the API's PAGE_SIZE (backend/core/settings.py)

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const orders = useOrders(filters);
  const summary = useOrderSummary();

  /** Change some filters; any change but the page itself goes back to page 1. */
  function update(changes: Partial<OrderFilters>) {
    const page = "page" in changes ? (changes.page ?? 1) : 1;
    setParams(writeFilters({ ...filters, ...changes, page }));
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const search = String(new FormData(event.currentTarget).get("pretraga") ?? "").trim();
    update({ search });
  }

  // The tab links keep the other filters, so switching tabs doesn't lose a search.
  const tabHref = (status: OrderFilters["status"]) => `?${writeFilters({ ...filters, status, page: 1 })}`;
  const counts = summary.data;
  const pages = orders.data ? Math.max(1, Math.ceil(orders.data.count / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader title="Porudžbine" />

      <nav aria-label="Status porudžbina" className={styles.tabs}>
        <Link to={tabHref(null)} className={styles.tab} aria-current={filters.status === null ? "page" : undefined}>
          Sve {counts && <span className={styles.count}>{counts.total}</span>}
        </Link>
        {STATUS_TABS.map((tab) => (
          <Link
            key={tab.status}
            to={tabHref(tab.status)}
            className={styles.tab}
            aria-current={filters.status === tab.status ? "page" : undefined}
          >
            {tab.label} {counts && <span className={styles.count}>{counts.by_status[tab.status]}</span>}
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
              placeholder="Broj, ime, email, telefon ili šifra proizvoda"
              className="input"
            />
          </label>
          <button type="submit" className="button">
            Traži
          </button>
        </form>
        <label className="field">
          Od
          <input
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(event) => update({ from: event.target.value })}
            className="input"
          />
        </label>
        <label className="field">
          Do
          <input
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(event) => update({ to: event.target.value })}
            className="input"
          />
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={filters.missingReceipt}
            onChange={(event) => update({ missingReceipt: event.target.checked })}
          />
          Bez fiskalnog računa {counts && <span className={styles.count}>{counts.missing_receipt}</span>}
        </label>
        {hasFilters(filters) && (
          <button
            type="button"
            className={styles.reset}
            onClick={() => update({ search: "", from: "", to: "", missingReceipt: false })}
          >
            Poništi filtere
          </button>
        )}
      </div>

      {orders.isPending ? (
        <OrdersTableSkeleton />
      ) : orders.isError ? (
        <ListError error={orders.error} onRetry={() => void orders.refetch()} onFirstPage={() => update({ page: 1 })} />
      ) : orders.data.results.length === 0 ? (
        <div className={styles.empty}>
          <p>Nema porudžbina u ovom prikazu.</p>
          {hasFilters(filters) && (
            <button
              type="button"
              className="button"
              onClick={() => update({ search: "", from: "", to: "", missingReceipt: false })}
            >
              Poništi filtere
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Dimmed while the next page or filter loads, so it's clear these rows are the old ones. */}
          <div className={orders.isPlaceholderData ? styles.stale : undefined}>
            <OrdersTable orders={orders.data.results} />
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
  // 404 on a list means the page number is past the end (e.g. an old link, or fewer
  // orders since): not an error worth retrying.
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
      <p>Porudžbine trenutno ne mogu da se učitaju.</p>
      <button type="button" className="button" onClick={onRetry}>
        Pokušaj ponovo
      </button>
    </div>
  );
}
