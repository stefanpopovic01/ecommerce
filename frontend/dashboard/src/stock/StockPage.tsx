import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { useCan } from "../auth/staff";
import list from "../components/ListPage.module.css";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import productStyles from "../products/ProductPage.module.css";
import { ProductStatusBadge } from "../products/ProductStatusBadge";
import { Available, Threshold } from "../products/StockCells";
import { StockDialog, type StockKind } from "../products/StockDialog";
import { StockHistory } from "../products/StockHistory";
import { ThresholdDialog } from "../products/ThresholdDialog";
import { variantLabel } from "../products/variantValues";

import { LEVEL_TABS, readFilters, shownSort, SORTS, writeFilters, type StockFilters } from "./filters";
import { useStock, type StockRow } from "./queries";
import styles from "./StockPage.module.css";

const PAGE_SIZE = 25; // the API's PAGE_SIZE (backend/core/settings.py)

/** Which dialog is open, by variant id: it then always shows the row as it is now. */
type OpenDialog = { kind: StockKind | "history" | "threshold"; variantId: string } | null;

/**
 * Zalihe: every variant's stock in one list, for the warehouse. Find one by SKU or
 * product name and receive goods, count it, or change its limit without opening the
 * product. Buttons only for roles that may use them, as on the product page.
 */
export function StockPage() {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const stock = useStock(filters);
  const [message, setMessage] = useState("");

  /** Change some filters; any change but the page itself goes back to page 1. */
  function update(changes: Partial<StockFilters>) {
    const page = "page" in changes ? (changes.page ?? 1) : 1;
    setParams(writeFilters({ ...filters, ...changes, page }));
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const search = String(new FormData(event.currentTarget).get("pretraga") ?? "").trim();
    update({ search });
  }

  // The tab links keep the search; the order goes back to the tab's own.
  const tabHref = (level: StockFilters["level"]) => `?${writeFilters({ ...filters, level, sort: "", page: 1 })}`;
  const pages = stock.data ? Math.max(1, Math.ceil(stock.data.count / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader title="Zalihe" />

      <nav aria-label="Zalihe" className={list.tabs}>
        {LEVEL_TABS.map((tab) => (
          <Link
            key={tab.level}
            to={tabHref(tab.level)}
            className={list.tab}
            aria-current={filters.level === tab.level ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      {filters.level && <p className={styles.note}>Samo ono što je u prodaji: aktivne varijante aktivnih proizvoda.</p>}

      <div className={list.filters}>
        {/* key: when the address changes (back button, "Poništi pretragu"), the box shows it. */}
        <form role="search" onSubmit={onSearch} className={list.search} key={filters.search}>
          <label className="field">
            Pretraga
            <input
              name="pretraga"
              type="search"
              defaultValue={filters.search}
              placeholder="Šifra ili naziv proizvoda"
              className="input"
            />
          </label>
          <button type="submit" className="button">
            Traži
          </button>
        </form>
        <label className="field">
          Redosled
          <select
            value={shownSort(filters)}
            onChange={(event) => update({ sort: event.target.value })}
            className="input"
          >
            {SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Always on the page, so screen readers announce the text when it appears. */}
      <p role="status" className={message ? productStyles.result : undefined}>
        {message}
      </p>

      {stock.isPending ? (
        <StockSkeleton />
      ) : stock.isError ? (
        <ListError error={stock.error} onRetry={() => void stock.refetch()} onFirstPage={() => update({ page: 1 })} />
      ) : stock.data.results.length === 0 ? (
        <div className={list.empty}>
          <p>{emptyText(filters)}</p>
          {filters.search && (
            <button type="button" className="button" onClick={() => update({ search: "" })}>
              Poništi pretragu
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Dimmed while the next page or filter loads, so it's clear these rows are the old ones. */}
          <div className={stock.isPlaceholderData ? list.stale : undefined}>
            <StockTable rows={stock.data.results} onMessage={setMessage} />
          </div>
          {pages > 1 && (
            <nav aria-label="Strane" className={list.pager}>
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

function emptyText(filters: StockFilters) {
  if (filters.search) return `Nijedna varijanta ne odgovara pretrazi „${filters.search}”.`;
  if (filters.level === "malo") return "Ništa nije pri kraju. Sve što je u prodaji ima dovoljno zaliha.";
  if (filters.level === "rasprodato") return "Ništa nije rasprodato.";
  return "Još nema varijanti. Dodaju se uz proizvod, na stranici Proizvodi.";
}

function StockTable({ rows, onMessage }: { rows: StockRow[]; onMessage: (message: string) => void }) {
  const can = useCan();
  const canChangeStock = can("catalog.change_inventory");
  const canSeeHistory = can("catalog.view_stockmovement");
  const hasActions = canChangeStock || canSeeHistory;
  const [open, setOpen] = useState<OpenDialog>(null);
  const openRow = open ? rows.find((row) => row.id === open.variantId) : undefined;
  const close = () => setOpen(null);
  const p = productStyles;

  return (
    <>
      <table className={`${p.table} ${styles.table}`}>
        <thead>
          <tr>
            <th scope="col">Varijanta</th>
            <th scope="col" className={p.number}>
              Na polici
            </th>
            <th scope="col" className={p.number}>
              Rezervisano
            </th>
            <th scope="col" className={p.number}>
              Dostupno
            </th>
            {hasActions && (
              <th scope="col">
                <span className={p.visuallyHidden}>Radnje</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className={p.variant}>
                <Link to={`/proizvodi/${row.product.id}`} className={styles.product}>
                  {row.product.name}
                </Link>
                <span>
                  {variantLabel(row)}
                  {row.product.status !== "active" && (
                    <span className={styles.status}>
                      <ProductStatusBadge status={row.product.status ?? "draft"} />
                    </span>
                  )}
                </span>
                <span className={p.muted}>šifra {row.sku}</span>
              </td>
              <td className={p.number} data-label="Na polici">
                {row.quantity}
              </td>
              <td className={p.number} data-label="Rezervisano">
                {row.reserved_quantity}
              </td>
              <td className={p.number} data-label="Dostupno">
                <Available variant={row} />
                <Threshold
                  variant={row}
                  onEdit={canChangeStock ? () => setOpen({ kind: "threshold", variantId: row.id }) : undefined}
                />
              </td>
              {hasActions && (
                <td className={`${p.actions} ${styles.actions}`}>
                  {canChangeStock && (
                    <>
                      <button
                        type="button"
                        className="button button-small"
                        aria-label={`Prijem robe za ${row.sku}`}
                        onClick={() => setOpen({ kind: "receive", variantId: row.id })}
                      >
                        Prijem robe
                      </button>
                      <button
                        type="button"
                        className="button button-small"
                        aria-label={`Popis za ${row.sku}`}
                        onClick={() => setOpen({ kind: "adjust", variantId: row.id })}
                      >
                        Popis
                      </button>
                    </>
                  )}
                  {canSeeHistory && (
                    <button
                      type="button"
                      className="button button-small"
                      aria-label={`Istorija za ${row.sku}`}
                      onClick={() => setOpen({ kind: "history", variantId: row.id })}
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

      {/* The same dialogs as on the product page. The label names the product too: here
          the variant alone ("Zapremina: 30 ml") doesn't say which product it is. */}
      {open?.kind === "threshold" && openRow && (
        <ThresholdDialog
          productId={openRow.product.id}
          variant={openRow}
          label={rowLabel(openRow)}
          onClose={close}
          onDone={onMessage}
        />
      )}
      {open?.kind === "history" && openRow && (
        <StockHistory variant={openRow} label={rowLabel(openRow)} onClose={close} />
      )}
      {(open?.kind === "receive" || open?.kind === "adjust") && openRow && (
        <StockDialog
          productId={openRow.product.id}
          variant={openRow}
          kind={open.kind}
          label={rowLabel(openRow)}
          onClose={close}
          onDone={onMessage}
        />
      )}
    </>
  );
}

/** "Losion za telo, Zapremina: 250 ml". */
function rowLabel(row: StockRow) {
  return `${row.product.name}, ${variantLabel(row)}`;
}

function ListError({ error, onRetry, onFirstPage }: { error: Error; onRetry: () => void; onFirstPage: () => void }) {
  // 404 on a list means the page number is past the end: not an error worth retrying.
  if (error instanceof ApiError && error.status === 404) {
    return (
      <div className={list.empty}>
        <p>Ova strana više ne postoji.</p>
        <button type="button" className="button" onClick={onFirstPage}>
          Na prvu stranu
        </button>
      </div>
    );
  }
  return (
    <div className={list.empty} role="alert">
      <p>Zalihe trenutno ne mogu da se učitaju.</p>
      <button type="button" className="button" onClick={onRetry}>
        Pokušaj ponovo
      </button>
    </div>
  );
}

/** The list's shape while it loads. */
function StockSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje zaliha" className={styles.skeleton}>
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <span style={{ width: "14rem" }} />
          <span style={{ width: "3rem", marginLeft: "auto" }} />
          <span style={{ width: "3rem" }} />
          <span style={{ width: "4rem" }} />
        </div>
      ))}
    </div>
  );
}
