import { ListingSkeleton } from "@/components/ListingSkeleton";

/** Shown by Next.js the moment a category link is clicked, until the page is ready. */
export default function CategoryLoading() {
  return <ListingSkeleton subcategories />;
}
