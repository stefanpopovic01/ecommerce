/**
 * The filters of a product listing, as they appear in the address:
 *
 *   ?na-stanju=1    only products that can be bought now
 *   ?na-akciji=1    only products with a crossed-out price
 *   ?od=1000        cheapest variant costs at least 1000 RSD
 *   ?do=3000        cheapest variant costs at most 3000 RSD
 *
 * Like the sort, these are read here and turned into Django's own parameters: a value
 * that doesn't make sense ("?od=abc") is ignored instead of passed on.
 */
export type Filters = {
  inStock: boolean;
  onSale: boolean;
  minPrice: number | null;
  maxPrice: number | null;
};

type SearchParams = Record<string, string | string[] | undefined>;

export function readFilters(query: SearchParams): Filters {
  return {
    inStock: query["na-stanju"] === "1",
    onSale: query["na-akciji"] === "1",
    minPrice: readPrice(query["od"]),
    maxPrice: readPrice(query["do"]),
  };
}

/** A whole number of dinars, or null for anything else (missing, "abc", "-5", "10.5"). */
function readPrice(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  return Number(value);
}

export function hasFilters(filters: Filters): boolean {
  return filters.inStock || filters.onSale || filters.minPrice !== null || filters.maxPrice !== null;
}

/** The parameters for Django's product list. Filters that are off are left out. */
export function filtersForApi(filters: Filters) {
  return {
    in_stock: filters.inStock || undefined,
    on_sale: filters.onSale || undefined,
    min_price: filters.minPrice ?? undefined,
    max_price: filters.maxPrice ?? undefined,
  };
}

/** The same filters back as address parameters, for links that keep them (page links). */
export function filtersForUrl(filters: Filters): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.inStock) params["na-stanju"] = "1";
  if (filters.onSale) params["na-akciji"] = "1";
  if (filters.minPrice !== null) params["od"] = String(filters.minPrice);
  if (filters.maxPrice !== null) params["do"] = String(filters.maxPrice);
  return params;
}
