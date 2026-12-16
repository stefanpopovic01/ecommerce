import { notFound } from "next/navigation";

import { getCollection } from "@/lib/catalog";

/**
 * Checks that the collection exists before anything is sent, for a real 404 status. Why
 * here and not in the page: see the category layout (app/kategorija/[slug]/layout.tsx).
 */
export default async function CollectionLayout({ children, params }: LayoutProps<"/kolekcija/[slug]">) {
  const { slug } = await params;
  if (!(await getCollection(slug))) notFound();
  return children;
}
