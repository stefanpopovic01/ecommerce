import type { Metadata } from "next";

import { SavedAddresses } from "@/components/SavedAddresses";

import styles from "../account.module.css";

export const metadata: Metadata = {
  title: "Adrese",
  robots: { index: false },
};

export default function AddressesPage() {
  return (
    <main className={`rose-light ${styles.page}`}>
      <div className="page-width">
        <SavedAddresses />
      </div>
    </main>
  );
}
