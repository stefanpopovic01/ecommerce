import { ListingSkeleton } from "@/components/ListingSkeleton";

/** Shown by Next.js the moment a collection link is clicked, until the page is ready. */
export default function CollectionLoading() {
  return <ListingSkeleton description />;
}
