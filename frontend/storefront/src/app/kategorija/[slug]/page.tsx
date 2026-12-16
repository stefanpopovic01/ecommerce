import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ListingControls } from "@/components/ListingControls";
import { Pagination } from "@/components/Pagination";
import { ProductGrid } from "@/components/ProductGrid";
import { SubcategoryLinks } from "@/components/SubcategoryLinks";
import { api } from "@/lib/api/server";
import { categoryHref, findCategory, getCategory, getCategoryTree } from "@/lib/catalog";
import { formatProductCount } from "@/lib/format";
import { filtersForApi, filtersForUrl, hasFilters, readFilters } from "@/lib/filters";
import { DEFAULT_SORT, findSort } from "@/lib/sorting";
import { withQuery } from "@/lib/url";

import styles from "./page.module.css";

// Must match PAGE_SIZE in Django's REST_FRAMEWORK settings: it's how many products one
// page of the API holds, so it decides how many page links there are.
const PAGE_SIZE = 25;

export async function generateMetadata({ params, searchParams }: PageProps<"/kategorija/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const category = await getCategory(slug);
  if (!category) return {};

  const metadata: Metadata = {
    title: category.name,
    alternates: { canonical: canonicalPath(slug, await searchParams) },
  };
  // No description in the admin: leave the key out, so the shop's own description from the
  // layout is kept. (Setting it to undefined would remove the description altogether.)
  if (category.description) metadata.description = category.description;
  return metadata;
}

/**
 * The address search engines should list for this view. Sorted and filtered views only
 * rearrange or narrow the category's products, so they all point to the plain category,
 * and Google doesn't count every combination as a copy. Page 2, 3... hold other products,
 * so they keep their own address.
 */
function canonicalPath(slug: string, query: Record<string, string | string[] | undefined>): string {
  const page = pageNumber(query.page) ?? 1;
  const rearranged = findSort(query.sort) !== DEFAULT_SORT || hasFilters(readFilters(query));
  if (rearranged || page === 1) return categoryHref(slug);
  return withQuery(categoryHref(slug), { page: String(page) });
}

/**
 * A category's products: the category and all its subcategories, 25 a page, newest first
 * unless ?sort says otherwise, narrowed by any filters in the address (lib/filters.ts).
 * Reading the address makes Next render this page on every request (not cached like the
 * home page), so prices and stock are always current.
 */
export default async function CategoryPage({ params, searchParams }: PageProps<"/kategorija/[slug]">) {
  const { slug } = await params;
  const query = await searchParams;
  const page = pageNumber(query.page);
  if (page === null) notFound();
  const sort = findSort(query.sort);
  const filters = readFilters(query);

  const [category, products, tree] = await Promise.all([
    getCategory(slug),
    api.GET("/api/products/", {
      params: { query: { category: slug, page, ordering: sort.ordering, ...filtersForApi(filters) } },
    }),
    getCategoryTree(),
  ]);

  if (!category) notFound();
  if (products.response.status === 404) notFound(); // a page number past the end
  if (!products.data) {
    throw new Error(`GET /api/products/?category=${slug} failed with ${products.response.status}`);
  }

  const { count, results } = products.data;

  // The pill links: a category with subcategories lists them; a subcategory lists its
  // siblings (its parent's subcategories). A category with neither shows none.
  const self = findCategory(tree, slug);
  const group = self && self.children.length > 0 ? self : category.parent && findCategory(tree, category.parent.slug);

  // What page links keep from the address; clearing the filters keeps only the sort.
  const sortParam: Record<string, string> = sort === DEFAULT_SORT ? {} : { sort: sort.value };
  const keep = { ...sortParam, ...filtersForUrl(filters) };
  const clearFiltersHref = withQuery(categoryHref(slug), sortParam);

  return (
    <main className={`page-width ${styles.page}`}>
      {category.parent && (
        <nav aria-label="Putanja" className={styles.trail}>
          <Link href={categoryHref(category.parent.slug)}>{category.parent.name}</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{category.name}</span>
        </nav>
      )}

      <h1 className={styles.title}>{category.name}</h1>
      {category.description && <p className={styles.description}>{category.description}</p>}

      {group && (
        <div className={styles.subcategories}>
          <SubcategoryLinks group={group} currentSlug={slug} />
        </div>
      )}

      {count === 0 && !hasFilters(filters) ? (
        <div className={styles.empty}>
          <p>U ovoj kategoriji još nema proizvoda.</p>
          <Link href="/">Nazad na početnu</Link>
        </div>
      ) : (
        <>
          <div className={styles.toolbar}>
            {/* key: the fields start from the address, so when it changes (the back
                button, "Poništi filtere") they're drawn again from the new one. */}
            <ListingControls
              key={withQuery("", keep)}
              action={categoryHref(slug)}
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
              <Pagination page={page} pageCount={Math.ceil(count / PAGE_SIZE)} basePath={categoryHref(slug)} keep={keep} />
            </>
          )}
        </>
      )}
    </main>
  );
}

/** "?page=2" gives 2, no ?page gives 1, anything else ("abc", "0", "2.5") gives null: a 404. */
function pageNumber(value: string | string[] | undefined): number | null {
  if (value === undefined) return 1;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return null;
  return Number(value);
}
