import { cache } from "react";

import { api } from "@/lib/api/server";
import type { components } from "@/lib/api/schema";

export type CategoryNode = {
  name: string;
  slug: string;
  image: string | null; // Cloudinary public_id of the category's picture, if it has one
  children: CategoryNode[];
};

/**
 * The category tree for the navigation (header, mobile menu, footer) and the home page.
 *
 * cache(): the header and the footer both ask for it while one page renders, and this
 * makes that a single request to Django.
 *
 * If Django can't be reached, it returns an empty list instead of throwing: the shop's
 * frame (logo, cart, footer) should still render, just without category links, rather
 * than every page failing because of the menu.
 */
export const getCategoryTree = cache(async (): Promise<CategoryNode[]> => {
  try {
    const { data, response } = await api.GET("/api/categories/");
    if (!data) {
      console.error(`GET /api/categories/ failed with ${response.status}`);
      return [];
    }
    return data.map(toNode);
  } catch (error) {
    console.error("GET /api/categories/ failed:", error);
    return [];
  }
});

// The schema types `children` loosely (the serializer is recursive), so give it its shape here.
function toNode(node: components["schemas"]["CategoryTreeNode"]): CategoryNode {
  const children = node.children as components["schemas"]["CategoryTreeNode"][];
  return { name: node.name, slug: node.slug, image: node.image, children: children.map(toNode) };
}

/** A category anywhere in the tree (any depth), or undefined if there's none with that slug. */
export function findCategory(tree: CategoryNode[], slug: string): CategoryNode | undefined {
  for (const node of tree) {
    if (node.slug === slug) return node;
    const found = findCategory(node.children, slug);
    if (found) return found;
  }
  return undefined;
}

/**
 * One category's name, description and parent, for its page.
 * cache(): the page's title (generateMetadata) and the page itself both need it; this
 * makes that one request. Returns null for an unknown slug; any other failure throws,
 * so the visitor gets an error page instead of a misleading "not found".
 */
export const getCategory = cache(async (slug: string) => {
  const { data, response } = await api.GET("/api/categories/{slug}/", { params: { path: { slug } } });
  if (response.status === 404) return null;
  if (!data) throw new Error(`GET /api/categories/${slug}/ failed with ${response.status}`);
  return data;
});

/**
 * One collection's name and description, for its page. Like getCategory: cache() shares
 * the request between the title and the page, an unknown slug gives null, any other
 * failure throws.
 */
export const getCollection = cache(async (slug: string) => {
  const { data, response } = await api.GET("/api/collections/{slug}/", { params: { path: { slug } } });
  if (response.status === 404) return null;
  if (!data) throw new Error(`GET /api/collections/${slug}/ failed with ${response.status}`);
  return data;
});

/**
 * One product with all its photos, sizes and details, for its page. Like getCategory:
 * cache() shares the request between the 404 check, the title and the page; an unknown
 * (or unpublished) product gives null, any other failure throws.
 */
export const getProduct = cache(async (slug: string) => {
  const { data, response } = await api.GET("/api/products/{slug}/", { params: { path: { slug } } });
  if (response.status === 404) return null;
  if (!data) throw new Error(`GET /api/products/${slug}/ failed with ${response.status}`);
  return data;
});

export type Product = components["schemas"]["ProductDetail"];
export type Variant = components["schemas"]["Variant"];

/**
 * The name/value pairs a shop types into the admin's "attributes" ({"Zapremina": "30 ml"}).
 * The API schema can only call that field "unknown", so check it's really an object and
 * keep only text values, instead of trusting it.
 */
export function readAttributes(value: unknown): [string, string][] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  return Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string");
}

/** The page with every product. One place, so every link agrees. */
export const ALL_PRODUCTS_HREF = "/proizvodi";

/** The search page; ?q= is what was searched for. */
export const SEARCH_HREF = "/pretraga";

/** Where a category's products are listed. */
export function categoryHref(slug: string): string {
  return `/kategorija/${slug}`;
}

/** Where a collection's products are listed. */
export function collectionHref(slug: string): string {
  return `/kolekcija/${slug}`;
}

/** A product's page. */
export function productHref(slug: string): string {
  return `/proizvod/${slug}`;
}
