import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CategoryLinks } from "@/components/CategoryLinks";
import listing from "@/components/Listing.module.css";
import { Pagination } from "@/components/Pagination";
import { ProductGrid } from "@/components/ProductGrid";
import { SearchForm } from "@/components/SearchForm";
import { api } from "@/lib/api/server";
import { ALL_PRODUCTS_HREF, categoryHref, getCategoryTree, SEARCH_HREF } from "@/lib/catalog";
import { formatProductCount } from "@/lib/format";
import { PAGE_SIZE, pageNumber } from "@/lib/listing";

import styles from "./page.module.css";

// Long enough for any real search; a longer one is cut rather than sent to the API whole.
const MAX_QUERY = 100;

/** What was searched for: ?q=, trimmed. A repeated ?q= (an array) counts as no search. */
function readQuery(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim().slice(0, MAX_QUERY) : "";
}

export async function generateMetadata({ searchParams }: PageProps<"/pretraga">): Promise<Metadata> {
  const query = readQuery((await searchParams).q);
  return {
    title: query ? `Pretraga: ${query}` : "Pretraga",
    // Google asks shops not to have their search results indexed: endless, thin pages.
    robots: { index: false },
  };
}

/**
 * /pretraga?q=serum: products whose name or description contains every word searched for
 * (the API's ?search=). Rendered on the server like the listings, so a search is an
 * ordinary address: shareable, and the form works before any JavaScript has loaded.
 */
export default async function SearchPage({ searchParams }: PageProps<"/pretraga">) {
  const params = await searchParams;
  const query = readQuery(params.q);
  const page = pageNumber(params.page);
  if (page === null) notFound();

  const [results, tree] = await Promise.all([
    // No search, no request: the page shows just the form.
    query ? api.GET("/api/products/", { params: { query: { search: query, page } } }) : null,
    getCategoryTree(), // already fetched for the header and footer: cached
  ]);

  // A page number past the last one: not found (a soft 404, see docs/decisions.md).
  if (results?.response.status === 404) notFound();
  if (results && !results.data) {
    throw new Error(`GET /api/products/?search= failed with ${results.response.status}`);
  }
  const data = results?.data;

  const categories = tree.length > 0 && (
    <CategoryLinks
      label="Kategorije"
      links={tree.map((category) => ({ name: category.name, href: categoryHref(category.slug) }))}
    />
  );

  return (
    <main className={`page-width ${listing.page}`}>
      <h1 className={listing.title}>{query ? `„${query}”` : "Pretraga"}</h1>
      {/* key: a new search draws the field again with the new words in it. */}
      <SearchForm key={query} query={query} />

      {!data ? (
        <div className={styles.suggest}>
          <p className={listing.description}>Ili izaberite kategoriju:</p>
          {categories}
        </div>
      ) : data.count === 0 ? (
        <div className={styles.suggest}>
          <p>
            Za „{query}” nismo našli proizvode. Probajte drugu reč, ili pogledajte{" "}
            <Link href={ALL_PRODUCTS_HREF}>sve proizvode</Link>.
          </p>
          {categories}
        </div>
      ) : (
        <>
          <p className={styles.count}>{formatProductCount(data.count)}</p>
          <ProductGrid products={data.results} />
          <Pagination
            page={page}
            pageCount={Math.ceil(data.count / PAGE_SIZE)}
            basePath={SEARCH_HREF}
            keep={{ q: query }}
          />
        </>
      )}
    </main>
  );
}
