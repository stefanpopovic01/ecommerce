import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";

import { useCan } from "../auth/staff";
import listStyles from "../components/ListPage.module.css";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import { stateText } from "../products/navigation";
import productStyles from "../products/ProductPage.module.css";

import { benefitText, codeStatus, minimumText, usesText, validityText } from "./codes";
import styles from "./Discounts.module.css";
import { useDiscountCodes, type DiscountCode, type DiscountFilters } from "./queries";
import { CodeStatusBadge } from "./StatusBadge";

const PAGE_SIZE = 25; // the API's PAGE_SIZE (backend/core/settings.py)

// The tabs: the address value, what the API filters on, the label.
const TABS = [
  { value: null, active: null, label: "Svi" },
  { value: "ukljuceni", active: true, label: "Uključeni" },
  { value: "iskljuceni", active: false, label: "Isključeni" },
] as const;

/** The address's ?... -> filters, like the product list: refresh and the back button keep them. */
function readFilters(params: URLSearchParams): DiscountFilters {
  const tab = TABS.find((option) => option.value === params.get("status")) ?? TABS[0];
  const page = Number(params.get("strana"));
  return {
    active: tab.active,
    search: params.get("pretraga") ?? "",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

function writeFilters(filters: DiscountFilters) {
  const params = new URLSearchParams();
  const tab = TABS.find((option) => option.active === filters.active);
  if (tab?.value) params.set("status", tab.value);
  if (filters.search) params.set("pretraga", filters.search);
  if (filters.page > 1) params.set("strana", String(filters.page));
  return params;
}

/** /popusti: every code, newest first, with what it gives and whether it works today. */
export function DiscountsPage() {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const codes = useDiscountCodes(filters);
  const can = useCan();
  const location = useLocation();
  const navigate = useNavigate();
  // A deleted code's page comes back here with "Kod … je obrisan."
  const [message] = useState(() => stateText(location.state, "message"));

  // Take the message out of the history entry once shown, or a reload would show it again.
  useEffect(() => {
    if (stateText(location.state, "message")) void navigate(location, { replace: true, state: null });
  }, [location, navigate]);

  function update(changes: Partial<DiscountFilters>) {
    const page = "page" in changes ? (changes.page ?? 1) : 1;
    setParams(writeFilters({ ...filters, ...changes, page }));
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    update({ search: String(new FormData(event.currentTarget).get("pretraga") ?? "").trim() });
  }

  const pages = codes.data ? Math.max(1, Math.ceil(codes.data.count / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader title="Popusti">
        {can("discounts.add_discountcode") && (
          <Link to="novi" className="button button-primary">
            Novi kod
          </Link>
        )}
      </PageHeader>

      <p role="status" className={message ? productStyles.result : undefined}>
        {message}
      </p>

      <nav aria-label="Uključeni ili isključeni" className={listStyles.tabs}>
        {TABS.map((tab) => (
          <Link
            key={tab.label}
            to={`?${writeFilters({ ...filters, active: tab.active, page: 1 })}`}
            className={listStyles.tab}
            aria-current={filters.active === tab.active ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <div className={listStyles.filters}>
        <form role="search" onSubmit={onSearch} className={listStyles.search} key={filters.search}>
          <label className="field">
            Pretraga
            <input
              name="pretraga"
              type="search"
              defaultValue={filters.search}
              placeholder="Kod ili opis"
              className="input"
            />
          </label>
          <button type="submit" className="button">
            Traži
          </button>
        </form>
        {filters.search && (
          <button type="button" className={listStyles.reset} onClick={() => update({ search: "" })}>
            Poništi pretragu
          </button>
        )}
      </div>

      {codes.isPending ? (
        <ListSkeleton />
      ) : codes.isError ? (
        codes.error instanceof ApiError && codes.error.status === 404 ? (
          <div className={listStyles.empty}>
            <p>Ova strana više ne postoji.</p>
            <button type="button" className="button" onClick={() => update({ page: 1 })}>
              Na prvu stranu
            </button>
          </div>
        ) : (
          <div className={listStyles.empty} role="alert">
            <p>Kodovi trenutno ne mogu da se učitaju.</p>
            <button type="button" className="button" onClick={() => void codes.refetch()}>
              Pokušaj ponovo
            </button>
          </div>
        )
      ) : codes.data.results.length === 0 ? (
        <div className={listStyles.empty}>
          <p>
            {filters.search
              ? `Nijedan kod ne odgovara pretrazi „${filters.search}”.`
              : filters.active === null
                ? "Još nema kodova za popust."
                : "Nema kodova u ovom prikazu."}
          </p>
          {filters.search ? (
            <button type="button" className="button" onClick={() => update({ search: "" })}>
              Poništi pretragu
            </button>
          ) : (
            filters.active === null &&
            can("discounts.add_discountcode") && (
              <Link to="novi" className="button button-primary">
                Napravi prvi kod
              </Link>
            )
          )}
        </div>
      ) : (
        <>
          <div className={codes.isPlaceholderData ? listStyles.stale : undefined}>
            <CodesTable codes={codes.data.results} />
          </div>
          {pages > 1 && (
            <nav aria-label="Strane" className={listStyles.pager}>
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

function CodesTable({ codes }: { codes: DiscountCode[] }) {
  const navigate = useNavigate();
  // The list's filters go along, so "← Popusti" on the code's page returns to the same view.
  const state = { listSearch: useLocation().search };

  return (
    <table className={`${styles.table} ${styles.list}`}>
      <thead>
        <tr>
          <th scope="col">Kod</th>
          <th scope="col">Popust</th>
          <th scope="col">Važi</th>
          <th scope="col" className={styles.number}>
            Korišćenja
          </th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        {codes.map((code) => (
          // The whole row opens the code for a mouse; the code is the real link, for the keyboard.
          <tr key={code.id} className={styles.row} onClick={() => void navigate(code.id, { state })}>
            <td>
              <span className={styles.codeCell}>
                <Link
                  to={code.id}
                  state={state}
                  onClick={(event) => event.stopPropagation()}
                  className={`${styles.code} ${styles.codeLink}`}
                >
                  {code.code}
                </Link>
                {code.description && <span className={styles.muted}>{code.description}</span>}
              </span>
            </td>
            <td>
              <span className={styles.benefit}>
                {benefitText(code)}
                {code.min_order_amount && <span className={styles.muted}>{minimumText(code)}</span>}
              </span>
            </td>
            <td className={styles.validity}>{validityText(code)}</td>
            <td className={styles.number}>
              {usesText(code)}
              <span className={`${styles.usesLabel} ${styles.muted}`}> korišćenja</span>
            </td>
            <td>
              <CodeStatusBadge status={codeStatus(code)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje kodova" className={styles.skeleton}>
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <span style={{ width: "8rem" }} />
          <span style={{ width: "5rem" }} />
          <span style={{ width: "12rem" }} />
          <span style={{ width: "3rem" }} />
        </div>
      ))}
    </div>
  );
}
