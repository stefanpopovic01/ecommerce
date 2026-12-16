import { ListingSkeleton } from "@/components/ListingSkeleton";

/** Shown by Next.js the moment a link to /proizvodi is clicked, until the page is ready. */
export default function AllProductsLoading() {
  return <ListingSkeleton description subcategories />;
}
