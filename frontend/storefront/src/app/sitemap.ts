import type { MetadataRoute } from "next";

import { legalHref, legalPages } from "@/config/legal";
import { api } from "@/lib/api/server";
import { ALL_PRODUCTS_HREF, type CategoryNode, categoryHref, collectionHref, getCategoryTree, productHref } from "@/lib/catalog";
import { SITE_URL } from "@/lib/site";

// Built at most once an hour: a new product appears in it within the hour, and search
// engines that read it often don't make Django list every product each time.
export const revalidate = 3600;

/**
 * /sitemap.xml: every public page, so search engines find new products without waiting to
 * follow a link to them. Only the pages anyone can see: account, checkout and order pages
 * are personal (and kept out of crawlers' way in robots.ts).
 *
 * No lastModified on products and categories: the API's lists don't carry a date of
 * change, and a made-up date is worse than none (search engines learn to ignore a sitemap
 * whose dates aren't true).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, collections, categories] = await Promise.all([
    allProducts(),
    activeCollections(),
    getCategoryTree(),
  ]);

  const paths = [
    "/",
    ALL_PRODUCTS_HREF,
    ...flatten(categories).map((category) => categoryHref(category.slug)),
    ...collections.map((collection) => collectionHref(collection.slug)),
    ...products.map((product) => productHref(product.slug)),
    ...legalPages.map((page) => legalHref(page.slug)),
  ];
  return paths.map((path) => ({ url: new URL(path, SITE_URL).href }));
}

/*
 * If the API can't be reached these throw, so the sitemap from the last good build is kept
 * rather than replaced by one that's missing every product.
 */

/** Every product, page after page (25 a page) until there's no next one. */
async function allProducts() {
  const products: { slug: string }[] = [];
  for (let page = 1; ; page++) {
    const { data, response } = await api.GET("/api/products/", { params: { query: { page } } });
    if (!data) throw new Error(`GET /api/products/?page=${page} failed with ${response.status}`);
    products.push(...data.results);
    if (!data.next) return products;
  }
}

/** The collections customers can see. A short list: the API sends it whole, not in pages. */
async function activeCollections() {
  const { data, response } = await api.GET("/api/collections/");
  if (!data) throw new Error(`GET /api/collections/ failed with ${response.status}`);
  return data;
}

/** The category tree as one list: top-level categories and every subcategory under them. */
function flatten(nodes: CategoryNode[]): CategoryNode[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children)]);
}
