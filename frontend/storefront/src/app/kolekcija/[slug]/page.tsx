import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import styles from "@/components/Listing.module.css";
import { ListingControls } from "@/components/ListingControls";
import { Pagination } from "@/components/Pagination";
import { ProductGrid } from "@/components/ProductGrid";
import { api } from "@/lib/api/server";
import { collectionHref, getCollection } from "@/lib/catalog";
import { formatProductCount } from "@/lib/format";
import { filtersForApi, filtersForUrl, hasFilters, readFilters } from "@/lib/filters";
import { canonicalPath, PAGE_SIZE, pageNumber } from "@/lib/listing";
import { COLLECTION_SORTS, findSort, sortForUrl } from "@/lib/sorting";
import { NOT_FOUND_TITLE } from "@/lib/site";
import { withQuery } from "@/lib/url";

export async function generateMetadata({ params, searchParams }: PageProps<"/kolekcija/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const collection = await getCollection(slug);
  if (!collection) return { title: NOT_FOUND_TITLE };

  const metadata: Metadata = {
    title: collection.name,
    alternates: { canonical: canonicalPath(collectionHref(slug), await searchParams, COLLECTION_SORTS) },
  };
  // As on the category page: without a description, the shop's own from the layout stays.
  if (collection.description) metadata.description = collection.description;
  return metadata;
}

/**
 * A collection's products, 25 a page: in the order the shop chose in the admin
 * ("Preporučeno", which sends no ordering), unless ?sort says otherwise, and narrowed by
 * any filters in the address. Rendered on every request, like the category page.
 */
export default async function CollectionPage({ params, searchParams }: PageProps<"/kolekcija/[slug]">) {
  const { slug } = await params;
  const query = await searchParams;
  const page = pageNumber(query.page);
  if (page === null) notFound();
  const sort = findSort(COLLECTION_SORTS, query.sort);
  const filters = readFilters(query);

  const [collection, products] = await Promise.all([
    getCollection(slug),
    api.GET("/api/products/", {
      params: { query: { collection: slug, page, ordering: sort.ordering, ...filtersForApi(filters) } },
    }),
  ]);

  if (!collection) notFound(); // already checked by the layout; this tells TypeScript it's there
  // A page number past the end. Streaming has started by now, so this is a 404 page with
  // status 200 and a noindex tag (docs/decisions.md, "Missing pages").
  if (products.response.status === 404) notFound();
  if (!products.data) {
    throw new Error(`GET /api/products/?collection=${slug} failed with ${products.response.status}`);
  }

  const { count, results } = products.data;

  // What page links keep from the address; clearing the filters keeps only the sort.
  const sortParam = sortForUrl(COLLECTION_SORTS, sort);
  const keep = { ...sortParam, ...filtersForUrl(filters) };
  const clearFiltersHref = withQuery(collectionHref(slug), sortParam);

  return (
    <main className={`page-width ${styles.page}`}>
      <h1 className={styles.title}>{collection.name}</h1>
      {collection.description && <p className={styles.description}>{collection.description}</p>}

      {count === 0 && !hasFilters(filters) ? (
        <div className={styles.empty}>
          <p>U ovoj kolekciji još nema proizvoda.</p>
          <Link href="/">Nazad na početnu</Link>
        </div>
      ) : (
        <>
          <div className={styles.toolbar}>
            {/* key: as on the category page, the fields are drawn again when the address changes. */}
            <ListingControls
              key={withQuery("", keep)}
              action={collectionHref(slug)}
              sortOptions={COLLECTION_SORTS}
              sort={sort.value}
              filters={filters}
            />
            <div className={styles.summary}>
              <p>{formatProductCount(count)}</p>
              {hasFilters(filters) && <Link href={clearFiltersHref}>Poništi filtere</Link>}
            </div>
          </div>

          {count === 0 ? (
            <p className={styles.noResults}>Nijedan proizvod ne odgovara izabranim filterima.</p>
          ) : (
            <>
              <ProductGrid products={results} />
              <Pagination
                page={page}
                pageCount={Math.ceil(count / PAGE_SIZE)}
                basePath={collectionHref(slug)}
                keep={keep}
              />
            </>
          )}
        </>
      )}
    </main>
  );
}
