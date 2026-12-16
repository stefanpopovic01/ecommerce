import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CategoryLinks } from "@/components/CategoryLinks";
import styles from "@/components/Listing.module.css";
import { ListingControls } from "@/components/ListingControls";
import { Pagination } from "@/components/Pagination";
import { ProductGrid } from "@/components/ProductGrid";
import { shop } from "@/config/shop";
import { api } from "@/lib/api/server";
import { ALL_PRODUCTS_HREF, categoryHref, getCategoryTree } from "@/lib/catalog";
import { formatProductCount } from "@/lib/format";
import { type Filters, filtersForApi, filtersForUrl, hasFilters, readFilters } from "@/lib/filters";
import { canonicalPath, PAGE_SIZE, pageNumber } from "@/lib/listing";
import { CATEGORY_SORTS, findSort, sortForUrl } from "@/lib/sorting";
import { withQuery } from "@/lib/url";

/** The heading and line under it: the sale's when "Na akciji" is ticked, else the shop's. */
function headingFor(filters: Filters) {
  const { title, text, saleTitle, saleText } = shop.allProducts;
  return filters.onSale ? { title: saleTitle, text: saleText } : { title, text };
}

export async function generateMetadata({ searchParams }: PageProps<"/proizvodi">): Promise<Metadata> {
  const query = await searchParams;
  const { title, text } = headingFor(readFilters(query));
  return {
    title,
    description: text,
    alternates: { canonical: canonicalPath(ALL_PRODUCTS_HREF, query, CATEGORY_SORTS) },
  };
}

/**
 * Every product in the shop, 25 a page, newest first unless ?sort says otherwise, narrowed
 * by any filters in the address. The same listing as a category page, without the
 * category: the top-level categories are pills to narrow it down in one click.
 * No slug, so nothing here can be unknown: no 404 check in a layout (docs/decisions.md,
 * "Missing pages"); only a bad page number gives a not-found page.
 */
export default async function AllProductsPage({ searchParams }: PageProps<"/proizvodi">) {
  const query = await searchParams;
  const page = pageNumber(query.page);
  if (page === null) notFound();
  const sort = findSort(CATEGORY_SORTS, query.sort);
  const filters = readFilters(query);

  const [products, tree] = await Promise.all([
    api.GET("/api/products/", {
      params: { query: { page, ordering: sort.ordering, ...filtersForApi(filters) } },
    }),
    getCategoryTree(), // already fetched for the header and footer: cached, no extra request
  ]);

  // A page number past the end: a not-found page with status 200 and noindex (see above).
  if (products.response.status === 404) notFound();
  if (!products.data) {
    throw new Error(`GET /api/products/ failed with ${products.response.status}`);
  }

  const { count, results } = products.data;
  const { title, text } = headingFor(filters);

  // What page links keep from the address; clearing the filters keeps only the sort.
  const sortParam = sortForUrl(CATEGORY_SORTS, sort);
  const keep = { ...sortParam, ...filtersForUrl(filters) };
  const clearFiltersHref = withQuery(ALL_PRODUCTS_HREF, sortParam);

  return (
    <main className={`page-width ${styles.page}`}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.description}>{text}</p>

      {tree.length > 0 && (
        <div className={styles.subcategories}>
          <CategoryLinks
            label="Kategorije"
            links={[
              { name: "Sve", href: ALL_PRODUCTS_HREF },
              ...tree.map((category) => ({ name: category.name, href: categoryHref(category.slug) })),
            ]}
            currentHref={ALL_PRODUCTS_HREF}
          />
        </div>
      )}

      {count === 0 && !hasFilters(filters) ? (
        <div className={styles.empty}>
          <p>Proizvodi uskoro stižu.</p>
          <Link href="/">Nazad na početnu</Link>
        </div>
      ) : (
        <>
          <div className={styles.toolbar}>
            {/* key: as on the category page, the fields are drawn again when the address changes. */}
            <ListingControls
              key={withQuery("", keep)}
              action={ALL_PRODUCTS_HREF}
              sortOptions={CATEGORY_SORTS}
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
              <Pagination page={page} pageCount={Math.ceil(count / PAGE_SIZE)} basePath={ALL_PRODUCTS_HREF} keep={keep} />
            </>
          )}
        </>
      )}
    </main>
  );
}
