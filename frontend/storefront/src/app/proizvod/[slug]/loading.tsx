import { ProductSkeleton } from "@/components/ProductSkeleton";

/** Shown by Next.js the moment a product link is clicked, until the page is ready. */
export default function ProductLoading() {
  return <ProductSkeleton />;
}
