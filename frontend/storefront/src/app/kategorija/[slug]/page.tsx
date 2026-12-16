import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Pagination } from "@/components/Pagination";
import { ProductGrid } from "@/components/ProductGrid";
import { SortSelect } from "@/components/SortSelect";
import { SubcategoryLinks } from "@/components/SubcategoryLinks";
import { api } from "@/lib/api/server";
import { categoryHref, findCategory, getCategory, getCategoryTree } from "@/lib/catalog";
import { formatProductCount } from "@/lib/format";
import { DEFAULT_SORT, findSort } from "@/lib/sorting";

import styles from "./page.module.css";

// Must match PAGE_SIZE in Django's REST_FRAMEWORK settings: it's how many products one
// page of the API holds, so it decides how many page links there are.
const PAGE_SIZE = 25;

export async function generateMetadata({ params }: PageProps<"/kategorija/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const category = await getCategory(slug);
  if (!category) return {};
  // No description in the admin: leave the key out, so the shop's own description from the
  // layout is kept. (Setting it to undefined would remove the description altogether.)
  if (!category.description) return { title: category.name };
  return { title: category.name, description: category.description };
}

/**
 * A category's products: the category and all its subcategories, 25 a page, newest first
 * unless ?sort says otherwise. Reading ?page and ?sort makes Next render this page on
 * every request (not cached like the home page), so prices and stock are always current.
 */
export default async function CategoryPage({ params, searchParams }: PageProps<"/kategorija/[slug]">) {
  const { slug } = await params;
  const query = await searchParams;
  const page = pageNumber(query.page);
  if (page === null) notFound();
  const sort = findSort(query.sort);

  const [category, products, tree] = await Promise.all([
    getCategory(slug),
    api.GET("/api/products/", { params: { query: { category: slug, page, ordering: sort.ordering } } }),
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

      {count === 0 ? (
        <div className={styles.empty}>
          <p>U ovoj kategoriji još nema proizvoda.</p>
          <Link href="/">Nazad na početnu</Link>
        </div>
      ) : (
        <>
          <div className={styles.toolbar}>
            <p className={styles.count}>{formatProductCount(count)}</p>
            {/* A GET form: choosing a sort goes to this page with ?sort=..., back on page 1. */}
            <Form action={categoryHref(slug)} scroll={false}>
              {/* key: when the address changes (the back button), start from its sort again. */}
              <SortSelect key={sort.value} value={sort.value} />
            </Form>
          </div>
          <ProductGrid products={results} />
          <Pagination
            page={page}
            pageCount={Math.ceil(count / PAGE_SIZE)}
            basePath={categoryHref(slug)}
            keep={sort === DEFAULT_SORT ? {} : { sort: sort.value }}
          />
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
