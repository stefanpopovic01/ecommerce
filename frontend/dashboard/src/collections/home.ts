import type { Collection } from "./queries";

/** How many collections the shop's home page shows (MAX_ROWS in the storefront's HomeCollections). */
export const HOME_ROWS = 3;

/**
 * The collections the home page really shows: the first three, in order, that are active
 * and marked for it. Any others marked for it don't fit.
 */
export function shownOnHome(collections: Collection[]) {
  const marked = collections.filter((collection) => collection.is_active && collection.show_on_home);
  return new Set(marked.slice(0, HOME_ROWS).map((collection) => collection.id));
}

/** A number that puts a new collection last. */
export function lastSortOrder(collections: Collection[]) {
  return collections.length === 0 ? 0 : Math.max(...collections.map((collection) => collection.sort_order ?? 0)) + 1;
}
