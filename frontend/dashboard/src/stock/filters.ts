/**
 * The stock list's filters live in the address (/zalihe?nivo=malo&pretraga=RT), like the
 * other lists: refresh, the back button and a shared link show the same list.
 */

/** The tabs. "" = every variant; the other two count only what's for sale. */
export type StockLevel = "" | "malo" | "rasprodato";

export const LEVEL_TABS: { level: StockLevel; label: string }[] = [
  { level: "", label: "Sve" },
  { level: "malo", label: "Pri kraju" },
  { level: "rasprodato", label: "Rasprodato" },
];

/** How the list is sorted: the address value and the API's ordering. */
export const SORTS = [
  { value: "sifra", ordering: "sku", label: "Šifra" },
  { value: "naziv", ordering: "product__name,sku", label: "Naziv proizvoda" },
  { value: "dostupno", ordering: "available,sku", label: "Najmanje dostupno" },
] as const;

export type StockFilters = {
  level: StockLevel;
  search: string;
  sort: string; // one of SORTS' values, or "" for the tab's own order
  page: number;
};

/**
 * The order when none is chosen: by SKU, the way shelves are labelled; on the two
 * running-out tabs, emptiest first, since that's what needs ordering first.
 */
export function shownSort(filters: StockFilters) {
  if (filters.sort) return filters.sort;
  return filters.level ? "dostupno" : "sifra";
}

/** The address's ?... -> filters. Anything unknown or malformed is simply ignored. */
export function readFilters(params: URLSearchParams): StockFilters {
  const level = params.get("nivo");
  const sort = params.get("redosled") ?? "";
  const page = Number(params.get("strana"));
  return {
    level: level === "malo" || level === "rasprodato" ? level : "",
    search: params.get("pretraga") ?? "",
    sort: SORTS.some((option) => option.value === sort) ? sort : "",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** Filters -> the address's ?..., leaving out what's at its default so links stay short. */
export function writeFilters(filters: StockFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.level) params.set("nivo", filters.level);
  if (filters.search) params.set("pretraga", filters.search);
  if (filters.sort) params.set("redosled", filters.sort);
  if (filters.page > 1) params.set("strana", String(filters.page));
  return params;
}

/** Filters -> the list endpoint's query (StaffStockFilter in backend/catalog/filters.py). */
export function toApiQuery(filters: StockFilters) {
  const level = { "": undefined, malo: "low", rasprodato: "out" } as const;
  return {
    level: level[filters.level],
    search: filters.search || undefined,
    ordering: SORTS.find((option) => option.value === shownSort(filters))?.ordering,
    page: filters.page,
  };
}
