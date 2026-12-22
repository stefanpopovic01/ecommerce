import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import styles from "@/components/Listing.module.css";
import { ListingControls } from "@/components/ListingControls";
import { Pagination } from "@/components/Pagination";
import { ProductGrid } from "@/components/ProductGrid";
import { CategoryLinks } from "@/components/CategoryLinks";
import { shop } from "@/config/shop";
import { api } from "@/lib/api/server";
import { categoryHref, findCategory, getCategory, getCategoryTree } from "@/lib/catalog";
import { cloudinaryImage } from "@/lib/cloudinary";
import { formatProductCount } from "@/lib/format";
import { filtersForApi, filtersForUrl, hasFilters, readFilters } from "@/lib/filters";
import { canonicalPath, PAGE_SIZE, pageNumber } from "@/lib/listing";
import { CATEGORY_SORTS, findSort, sortForUrl } from "@/lib/sorting";
import { NOT_FOUND_TITLE } from "@/lib/site";
import { withQuery } from "@/lib/url";

export async function generateMetadata({ params, searchParams }: PageProps<"/kategorija/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const category = await getCategory(slug);
  if (!category) return { title: NOT_FOUND_TITLE };

  const metadata: Metadata = {
    title: category.name,
    alternates: { canonical: canonicalPath(categoryHref(slug), await searchParams, CATEGORY_SORTS) },
  };
  // No description in the admin: leave the key out, so the shop's own description from the
  // layout is kept. (Setting it to undefined would remove the description altogether.)
  if (category.description) metadata.description = category.description;

  // A shared link shows the category's own photo, where the admin gave it one; otherwise
  // the shop's picture (opengraph-image.tsx). The photo is in the tree, which the header
  // has already loaded: cached, no extra request.
  const image = findCategory(await getCategoryTree(), slug)?.image;
  if (image) {
    metadata.openGraph = {
      siteName: shop.name,
      locale: "sr_RS",
      images: [{ url: cloudinaryImage(image, "c_fill,w_1200,h_630,f_jpg,q_auto"), width: 1200, height: 630 }],
    };
  }
  return metadata;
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
  const sort = findSort(CATEGORY_SORTS, query.sort);
  const filters = readFilters(query);

  const [category, products, tree] = await Promise.all([
    getCategory(slug),
    api.GET("/api/products/", {
      params: { query: { category: slug, page, ordering: sort.ordering, ...filtersForApi(filters) } },
    }),
    getCategoryTree(),
  ]);

  if (!category) notFound(); // already checked by the layout; this tells TypeScript it's there
  // A page number past the end. Streaming has started by now, so this is a 404 page with
  // status 200 and a noindex tag (docs/decisions.md, "Missing pages").
  if (products.response.status === 404) notFound();
  if (!products.data) {
    throw new Error(`GET /api/products/?category=${slug} failed with ${products.response.status}`);
  }

  const { count, results } = products.data;

  // The pill links: a category with subcategories lists them; a subcategory lists its
  // siblings (its parent's subcategories). A category with neither shows none.
  const self = findCategory(tree, slug);
  const group = self && self.children.length > 0 ? self : category.parent && findCategory(tree, category.parent.slug);

  // What page links keep from the address; clearing the filters keeps only the sort.
  const sortParam = sortForUrl(CATEGORY_SORTS, sort);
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
          <CategoryLinks
            label="Potkategorije"
            links={[
              { name: "Sve", href: categoryHref(group.slug) },
              ...group.children.map((child) => ({ name: child.name, href: categoryHref(child.slug) })),
            ]}
            currentHref={categoryHref(slug)}
          />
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
              <Pagination page={page} pageCount={Math.ceil(count / PAGE_SIZE)} basePath={categoryHref(slug)} keep={keep} />
            </>
          )}
        </>
      )}
    </main>
  );
}
