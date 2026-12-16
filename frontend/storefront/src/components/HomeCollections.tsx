import { api } from "@/lib/api/server";

import { CollectionRow } from "./CollectionRow";

// More rows would push the rest of the home page (categories, about, FAQ) too far down.
const MAX_ROWS = 3;

/**
 * The product rows on the home page: the first three collections the shop ticked
 * "show on home" for, in the shop's own order. If the API is down, the home page shows no rows.
 */
export async function HomeCollections() {
  const { data } = await api.GET("/api/collections/", {
    params: { query: { show_on_home: true } },
  });

  if (!data) {
    return null;
  }

  // Each row fetches its own products. React renders the rows side by side, so those
  // requests run at the same time, not one after another.
  return data.slice(0, MAX_ROWS).map((collection) => <CollectionRow key={collection.id} collection={collection} />);
}
