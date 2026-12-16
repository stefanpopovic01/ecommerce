import { notFound } from "next/navigation";

import { getCategory } from "@/lib/catalog";

/**
 * Checks that the category exists before anything is sent. The page's loading.tsx starts
 * the response (status 200) the moment it shows, so a notFound() in the page would come
 * too late for a real 404 status. A layout renders before that, so here it still counts.
 * getCategory is cached for the request, so the page reuses this answer: one request.
 */
export default async function CategoryLayout({ children, params }: LayoutProps<"/kategorija/[slug]">) {
  const { slug } = await params;
  if (!(await getCategory(slug))) notFound();
  return children;
}
