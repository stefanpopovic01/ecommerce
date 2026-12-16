import { api } from "@/lib/api/server";
import type { components } from "@/lib/api/schema";
import { collectionHref } from "@/lib/catalog";

import { ProductRow } from "./ProductRow";

type Collection = components["schemas"]["Collection"];

/**
 * One collection as a row of products on the home page. The collection's name and
 * description are the heading, so the shop renames a row in the admin, not in code.
 * If the collection has no products or the API is down, the row isn't shown.
 */
export async function CollectionRow({ collection }: { collection: Collection }) {
  const { data } = await api.GET("/api/products/", {
    params: { query: { collection: collection.slug } },
  });

  if (!data || data.results.length === 0) {
    return null;
  }

  return (
    <ProductRow
      id={`collection-${collection.slug}`}
      title={collection.name}
      description={collection.description}
      products={data.results}
      href={collectionHref(collection.slug)}
      total={data.count}
    />
  );
}
