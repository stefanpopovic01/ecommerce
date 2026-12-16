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

/** Where a category's products are listed. One place, so every link agrees. */
export function categoryHref(slug: string): string {
  return `/kategorija/${slug}`;
}

/** A product's page. */
export function productHref(slug: string): string {
  return `/proizvod/${slug}`;
}
