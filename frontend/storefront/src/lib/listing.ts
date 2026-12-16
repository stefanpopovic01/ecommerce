import { hasFilters, readFilters } from "@/lib/filters";
import { findSort, type SortOption } from "@/lib/sorting";
import { withQuery } from "@/lib/url";

type Query = Record<string, string | string[] | undefined>;

// Must match PAGE_SIZE in Django's REST_FRAMEWORK settings: it's how many products one
// page of the API holds, so it decides how many page links there are.
export const PAGE_SIZE = 25;

/** "?page=2" gives 2, no ?page gives 1, anything else ("abc", "0", "2.5") gives null: a 404. */
export function pageNumber(value: string | string[] | undefined): number | null {
  if (value === undefined) return 1;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return null;
  return Number(value);
}

/**
 * The address search engines should list for a listing view. Sorted and filtered views
 * only rearrange or narrow the same products, so they all point to the plain listing, and
 * Google doesn't count every combination as a copy. Page 2, 3... hold other products, so
 * they keep their own address.
 */
export function canonicalPath(basePath: string, query: Query, sortOptions: readonly SortOption[]): string {
  const page = pageNumber(query.page) ?? 1;
  const rearranged = findSort(sortOptions, query.sort) !== sortOptions[0] || hasFilters(readFilters(query));
  if (rearranged || page === 1) return basePath;
  return withQuery(basePath, { page: String(page) });
}
