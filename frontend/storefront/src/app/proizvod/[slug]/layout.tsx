import { notFound } from "next/navigation";

import { getProduct } from "@/lib/catalog";

/**
 * Checks that the product exists (and is published) before anything is sent, for a real
 * 404 status. Why here and not in the page: see app/kategorija/[slug]/layout.tsx.
 */
export default async function ProductLayout({ children, params }: LayoutProps<"/proizvod/[slug]">) {
  const { slug } = await params;
  if (!(await getProduct(slug))) notFound();
  return children;
}
