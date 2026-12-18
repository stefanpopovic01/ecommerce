"use client";

import Link from "next/link";
import { useState } from "react";

import styles from "@/app/nalog/account.module.css";
import { ACCOUNT_HREF } from "@/lib/account";
import { browserApi } from "@/lib/api/browser";
import { localPhone } from "@/lib/format";

import { AccountSkeleton } from "./AccountSkeleton";
import { AddressForm } from "./AddressForm";
import { type SavedAddress, useSavedAddresses } from "./useSavedAddresses";
import { useRequireLogin } from "./useRequireLogin";

/** The customer's saved addresses: add, edit, delete, and pick the defaults checkout starts with. */
export function SavedAddresses() {
  const user = useRequireLogin();
  const { addresses, failed, reload } = useSavedAddresses(user !== null);
  // Which address the form is open for: "new", an address id, or nothing.
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null); // asked "delete?", not yet sure
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!user) return <AccountSkeleton />;

  async function change(id: string, send: () => Promise<{ response: Response }>) {
    if (busy) return;
    setBusy(id);
    setError(null);
    try {
      const { response } = await send();
      if (!response.ok) setError("Promena nije sačuvana. Pokušajte ponovo.");
    } catch {
      setError("Promena nije sačuvana. Proverite vezu sa internetom.");
    }
    setBusy(null);
    setConfirming(null);
    reload();
  }

  const remove = (id: string) =>
    change(id, () => browserApi.DELETE("/api/auth/addresses/{id}/", { params: { path: { id } } }));
  const makeDefault = (id: string, kind: "is_default_shipping" | "is_default_billing") =>
    change(id, () => browserApi.PATCH("/api/auth/addresses/{id}/", { params: { path: { id } }, body: { [kind]: true } }));

  const done = () => {
    setEditing(null);
    reload();
  };

  return (
    <>
      <Link href={ACCOUNT_HREF} className={styles.back}>
        Nalog
      </Link>
      <div className={styles.head}>
        <h1 className={styles.title}>Adrese</h1>
        {editing !== "new" && addresses !== null && addresses.length < 10 && (
          <button type="button" className={styles.button} onClick={() => setEditing("new")}>
            Dodaj adresu
          </button>
        )}
      </div>
      <p className={`${styles.muted} ${styles.intro}`}>Pri poručivanju birate jednu od njih umesto da je kucate.</p>

      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}

      {editing === "new" && <AddressForm onDone={done} onCancel={() => setEditing(null)} />}

      {failed ? (
        <p className={styles.error}>Adrese trenutno ne možemo da prikažemo. Osvežite stranicu.</p>
      ) : addresses === null ? (
        <span className={`skeleton ${styles.skeletonBlock}`} aria-hidden="true" />
      ) : addresses.length === 0 && editing !== "new" ? (
        <p className={styles.muted}>Još nemate sačuvanih adresa.</p>
      ) : (
        <ul className={styles.addresses}>
          {addresses.map((address) =>
            editing === address.id ? (
              <li key={address.id}>
                <AddressForm address={address} onDone={done} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li key={address.id} className={styles.addressCard} aria-busy={busy === address.id}>
                <AddressCard address={address} />
                <div className={styles.actions}>
                  <button type="button" className={styles.linkButton} onClick={() => setEditing(address.id)}>
                    Izmeni
                  </button>
                  {!address.is_default_shipping && (
                    <button type="button" className={styles.linkButton} onClick={() => makeDefault(address.id, "is_default_shipping")}>
                      Za dostavu
                    </button>
                  )}
                  {!address.is_default_billing && (
                    <button type="button" className={styles.linkButton} onClick={() => makeDefault(address.id, "is_default_billing")}>
                      Za račun
                    </button>
                  )}
                  {confirming === address.id ? (
                    <>
                      <button type="button" className={styles.linkButton} onClick={() => remove(address.id)}>
                        Da, obriši
                      </button>
                      <button type="button" className={styles.linkButton} onClick={() => setConfirming(null)}>
                        Ne
                      </button>
                    </>
                  ) : (
                    <button type="button" className={styles.linkButton} onClick={() => setConfirming(address.id)}>
                      Obriši
                    </button>
                  )}
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </>
  );
}

function AddressCard({ address }: { address: SavedAddress }) {
  return (
    <div>
      <p className={styles.addressTitle}>
        {address.label || address.full_name}
        {address.is_default_shipping && <span className={styles.status}>Dostava</span>}
        {address.is_default_billing && <span className={styles.status}>Račun</span>}
      </p>
      <address className={styles.addressLines}>
        {address.label && (
          <>
            {address.full_name}
            <br />
          </>
        )}
        {address.line1}
        {address.line2 && `, ${address.line2}`}
        <br />
        {address.postal_code} {address.city}
        {address.phone && (
          <>
            <br />
            {localPhone(address.phone)}
          </>
        )}
      </address>
    </div>
  );
}
