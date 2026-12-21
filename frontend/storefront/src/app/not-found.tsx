import type { Metadata } from "next";
import Link from "next/link";

import { CategoryLinks } from "@/components/CategoryLinks";
import { ALL_PRODUCTS_HREF, categoryHref, getCategoryTree } from "@/lib/catalog";
import { NOT_FOUND_TITLE } from "@/lib/site";

import styles from "./not-found.module.css";

// Next.js answers with status 404 and adds noindex itself; this only names the tab.
export const metadata: Metadata = {
  title: NOT_FOUND_TITLE,
};

/**
 * Every "not found": an address that doesn't exist, a deleted product's or category's old
 * link, a page number past the end. Someone landing here usually came for a product, so
 * the page offers the way back to the products rather than just an apology.
 */
export default async function NotFound() {
  // Already fetched for the header and footer: cached, no extra request (and an empty
  // list if the API is down, so this page still works then).
  const categories = await getCategoryTree();

  return (
    <main className={`rose-light ${styles.page}`}>
      <div className={styles.content}>
        <h1 className={styles.title}>Ova stranica nije pronađena</h1>
        <p className={styles.lead}>
          Možda je proizvod u međuvremenu uklonjen iz ponude, ili adresa nije dobro upisana.
        </p>
        <div className={styles.actions}>
          <Link href={ALL_PRODUCTS_HREF} className={`${styles.button} ${styles.primary}`}>
            Pogledaj proizvode
          </Link>
          <Link href="/" className={`${styles.button} ${styles.secondary}`}>
            Početna strana
          </Link>
        </div>
        {categories.length > 0 && (
          <div className={styles.categories}>
            <CategoryLinks
              label="Kategorije"
              links={categories.map((category) => ({ name: category.name, href: categoryHref(category.slug) }))}
            />
          </div>
        )}
      </div>
    </main>
  );
}
