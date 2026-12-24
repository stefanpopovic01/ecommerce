import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { useCan } from "../auth/staff";
import { Modal } from "../components/Modal";
import modalStyles from "../components/Modal.module.css";
import { PageHeader } from "../components/PageHeader";
import { ApiError } from "../lib/api/query";
import { formatDateTime, formatMoney } from "../lib/format";
import { isOrderStatus, STATUS_LABELS as ORDER_STATUS_LABELS } from "../orders/labels";
import { stateText } from "../products/navigation";
import productStyles from "../products/ProductPage.module.css";

import { benefitText, codeStatus, TYPE_LABELS, usesText } from "./codes";
import styles from "./Discounts.module.css";
import {
  useDeleteDiscountCode,
  useDiscountCode,
  useDiscountUsages,
  useUpdateDiscountCode,
  type DiscountCode,
} from "./queries";
import { CodeStatusBadge } from "./StatusBadge";

const PAGE_SIZE = 25; // the API's PAGE_SIZE (backend/core/settings.py)

/** /popusti/:id: what the code gives, its limits, and the orders that used it. */
export function DiscountPage() {
  const { codeId = "" } = useParams();
  const code = useDiscountCode(codeId);
  const listSearch = stateText(useLocation().state, "listSearch");

  return (
    <>
      <Link to={`/popusti${listSearch}`} className={productStyles.back}>
        ← Popusti
      </Link>
      {code.isPending ? (
        <PageSkeleton />
      ) : code.isError ? (
        <div className={productStyles.error} role="alert">
          <p>
            {code.error instanceof ApiError && code.error.status === 404
              ? "Ovaj kod ne postoji. Možda je obrisan."
              : "Kod trenutno ne može da se učita."}
          </p>
          {!(code.error instanceof ApiError && code.error.status === 404) && (
            <button type="button" className="button" onClick={() => void code.refetch()}>
              Pokušaj ponovo
            </button>
          )}
        </div>
      ) : (
        // key: a message about one code doesn't carry over to the next.
        <CodeDetails key={codeId} code={code.data} listSearch={listSearch} />
      )}
    </>
  );
}

function CodeDetails({ code, listSearch }: { code: DiscountCode; listSearch: string }) {
  const can = useCan();
  const location = useLocation();
  const navigate = useNavigate();
  const toggle = useUpdateDiscountCode(code.id);
  const [deleting, setDeleting] = useState(false);
  // The form comes back here with "Kod je sačuvan."
  const [message, setMessage] = useState(() => stateText(location.state, "message"));

  // Take the message out of the history entry once shown, or a reload would show it again.
  useEffect(() => {
    if (stateText(location.state, "message")) {
      void navigate(location, { replace: true, state: { listSearch } });
    }
  }, [location, navigate, listSearch]);

  const canChange = can("discounts.change_discountcode");
  const canDelete = can("discounts.delete_discountcode") && !code.has_been_used;

  function switchOnOff() {
    setMessage("");
    toggle.mutate(
      { is_active: !code.is_active },
      {
        onSuccess: (saved) =>
          setMessage(saved.is_active ? "Kod je uključen. Kupci mogu da ga koriste." : "Kod je isključen."),
      },
    );
  }

  return (
    <>
      <PageHeader title={code.code} titleClassName={`${styles.code} ${styles.title}`}>
        {canChange && (
          <>
            <Link to="izmena" state={{ listSearch }} className="button">
              Izmeni
            </Link>
            <button type="button" className="button" disabled={toggle.isPending} onClick={switchOnOff}>
              {toggle.isPending ? "Čuvanje…" : code.is_active ? "Isključi" : "Uključi"}
            </button>
          </>
        )}
        {canDelete && (
          <button type="button" className="button button-danger" onClick={() => setDeleting(true)}>
            Obriši
          </button>
        )}
      </PageHeader>
      <p className={productStyles.summary}>
        <CodeStatusBadge status={codeStatus(code)} />
        <span>{benefitText(code)}</span>
        {code.description && <span>{code.description}</span>}
      </p>

      <p role="status" className={message ? productStyles.result : undefined}>
        {message}
      </p>
      {toggle.error && (
        <p className="form-error" role="alert">
          {toggle.error instanceof ApiError && toggle.error.status === 403
            ? "Vaša uloga ne dozvoljava ovu radnju."
            : "Nije sačuvano. Proverite vezu i pokušajte ponovo."}
        </p>
      )}

      <div className={productStyles.layout}>
        <div className={productStyles.main}>
          <Usages codeId={code.id} />
        </div>
        <div className={productStyles.side}>
          <section className={productStyles.panel}>
            <h2>Podaci</h2>
            <dl className={productStyles.facts}>
              <dt>Vrsta</dt>
              <dd>{TYPE_LABELS[code.type]}</dd>
              <dt>Popust</dt>
              <dd>{benefitText(code)}</dd>
              <dt>Minimalni iznos porudžbine</dt>
              <dd>{code.min_order_amount ? formatMoney(code.min_order_amount) : "Bez minimuma"}</dd>
              <dt>Važi od</dt>
              <dd>{code.starts_at ? formatDateTime(code.starts_at) : "Odmah"}</dd>
              <dt>Važi do</dt>
              <dd>{code.ends_at ? formatDateTime(code.ends_at) : "Bez roka"}</dd>
              <dt>Iskorišćen</dt>
              <dd>
                {usesText(code)}
                {code.usage_limit == null ? " puta, bez ograničenja" : " puta"}
              </dd>
              <dt>Po kupcu</dt>
              <dd>
                {code.usage_limit_per_email == null
                  ? "Bez ograničenja"
                  : `Najviše ${code.usage_limit_per_email} put${code.usage_limit_per_email === 1 ? "" : "a"}`}
              </dd>
              <dt>Napravljen</dt>
              <dd>{formatDateTime(code.created_at)}</dd>
            </dl>
            {code.has_been_used && (
              <p className={styles.lockNote}>
                Kod je već korišćen, pa mu se kod, vrsta i iznos ne mogu menjati, a ne može ni da se obriše: stare
                porudžbine ga pominju. Ako ne treba više da važi, isključite ga.
              </p>
            )}
          </section>
        </div>
      </div>

      {deleting && (
        <DeleteDialog
          code={code}
          onClose={() => setDeleting(false)}
          onDeleted={() =>
            void navigate(`/popusti${listSearch}`, { state: { message: `Kod ${code.code} je obrisan.` } })
          }
        />
      )}
    </>
  );
}

/** Every order that used the code. Cancelled ones stay on the list, marked: they don't count. */
function Usages({ codeId }: { codeId: string }) {
  const [page, setPage] = useState(1);
  const usages = useDiscountUsages(codeId, page);
  const pages = usages.data ? Math.max(1, Math.ceil(usages.data.count / PAGE_SIZE)) : 1;

  return (
    <section className={productStyles.panel} aria-labelledby="code-usages">
      <h2 id="code-usages">Porudžbine sa ovim kodom</h2>
      {usages.isPending ? (
        <UsagesSkeleton />
      ) : usages.isError ? (
        <div role="alert">
          <p>Porudžbine trenutno ne mogu da se učitaju.</p>
          <button type="button" className="button" onClick={() => void usages.refetch()}>
            Pokušaj ponovo
          </button>
        </div>
      ) : usages.data.results.length === 0 ? (
        <p className={productStyles.muted}>Kod još nije korišćen.</p>
      ) : (
        <>
          <table className={`${styles.table} ${styles.usages} ${usages.isPlaceholderData ? productStyles.muted : ""}`}>
            <thead>
              <tr>
                <th scope="col">Porudžbina</th>
                <th scope="col">Kupac</th>
                <th scope="col" className={styles.number}>
                  Popust
                </th>
                <th scope="col" className={styles.number}>
                  Ukupno
                </th>
              </tr>
            </thead>
            <tbody>
              {usages.data.results.map((usage) => {
                const cancelled = usage.order_status === "cancelled";
                return (
                  <tr key={usage.order_number} className={cancelled ? styles.cancelledRow : undefined}>
                    <td>
                      <Link to={`/porudzbine/${usage.order_number}`} className={styles.orderLink}>
                        {usage.order_number}
                      </Link>
                      <span className={styles.notCounted}>
                        {formatDateTime(usage.created_at)}
                        {cancelled
                          ? " · otkazana, ne računa se"
                          : isOrderStatus(usage.order_status)
                            ? ` · ${ORDER_STATUS_LABELS[usage.order_status]}`
                            : ""}
                      </span>
                    </td>
                    <td className={styles.email}>{usage.email}</td>
                    {/* The line-through goes on the amount only, not on the phone's label before it. */}
                    <td className={styles.number} data-label="Popust">
                      <span className={styles.amount}>{formatMoney(usage.discount_total)}</span>
                    </td>
                    <td className={styles.number} data-label="Ukupno">
                      <span className={styles.amount}>{formatMoney(usage.grand_total)}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {pages > 1 && (
            <nav aria-label="Strane porudžbina" className={styles.pager}>
              <button type="button" className="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Prethodna
              </button>
              <span>
                Strana {page} od {pages}
              </span>
              <button type="button" className="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Sledeća
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

function DeleteDialog({
  code,
  onClose,
  onDeleted,
}: {
  code: DiscountCode;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const remove = useDeleteDiscountCode();

  return (
    <Modal ref={dialog} labelledBy="delete-code-title" busy={remove.isPending} onClose={onClose}>
      <div className={modalStyles.form}>
        <h2 id="delete-code-title">Obrisati kod {code.code}?</h2>
        <p>Kod nije korišćen, pa ga nijedna porudžbina ne pominje. Posle brisanja kupci ga više ne mogu uneti.</p>
        {remove.error && (
          <p className="form-error" role="alert">
            {remove.error instanceof ApiError && remove.error.code === "discount_used"
              ? "Kod je u međuvremenu iskorišćen, pa ne može da se obriše. Možete ga isključiti."
              : remove.error instanceof ApiError && remove.error.status === 403
                ? "Vaša uloga ne dozvoljava ovu radnju."
                : remove.error instanceof ApiError && remove.error.status === 404
                  ? "Ovaj kod je već obrisan."
                  : "Nije obrisano. Proverite vezu i pokušajte ponovo."}
          </p>
        )}
        <div className={modalStyles.buttons}>
          <button
            type="button"
            className="button"
            onClick={() => dialog.current?.close()}
            disabled={remove.isPending}
            autoFocus
          >
            Odustani
          </button>
          <button
            type="button"
            className="button button-danger-solid"
            disabled={remove.isPending}
            onClick={() => remove.mutate(code.id, { onSuccess: onDeleted })}
          >
            {remove.isPending ? "Brisanje…" : "Obriši"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function UsagesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje porudžbina" className={styles.skeleton}>
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <span style={{ width: "8rem" }} />
          <span style={{ width: "12rem" }} />
          <span style={{ width: "5rem" }} />
        </div>
      ))}
    </div>
  );
}

/** The page's shape while the code loads. */
function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Učitavanje koda">
      <div className={styles.skeletonRow}>
        <span style={{ width: "12rem", height: "1.75rem" }} />
      </div>
      <div className={productStyles.layout}>
        <div className={productStyles.panel}>
          <UsagesSkeleton />
        </div>
        <div className={productStyles.panel}>
          <div className={styles.skeletonRow}>
            <span style={{ width: "10rem" }} />
          </div>
        </div>
      </div>
    </div>
  );
}
