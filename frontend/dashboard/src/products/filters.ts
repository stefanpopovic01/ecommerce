/**
 * The product list's filters live in the address (/proizvodi?status=active&pretraga=serum),
 * like the order list's: refresh, the back button and a shared link show the same list.
 */
import { isProductStatus, type ProductStatus } from "./labels";

/** "" = every product; the other two map to the API's in_stock=true / false. */
export type StockFilter = "" | "na-stanju" | "rasprodato";

/** How the list is sorted: the address value and the API's ordering. */
export const SORTS = [
  { value: "", ordering: "-created_at", label: "Najnoviji" },
  { value: "izmenjeni", ordering: "-updated_at", label: "Poslednje izmenjeni" },
  { value: "naziv", ordering: "name", label: "Naziv (A–Ž)" },
  { value: "cena", ordering: "min_price", label: "Cena, od najniže" },
  { value: "cena-opadajuce", ordering: "-min_price", label: "Cena, od najviše" },
  { value: "zalihe", ordering: "available_stock", label: "Najmanje na stanju" },
] as const;

export type ProductFilters = {
  status: ProductStatus | null; // null: every status
  search: string;
  category: string; // a category id, or "" for every category
  stock: StockFilter;
  sort: string; // one of SORTS' values
  page: number;
};

/** The address's ?... -> filters. Anything unknown or malformed is simply ignored. */
export function readFilters(params: URLSearchParams): ProductFilters {
  const status = params.get("status");
  const stock = params.get("zalihe");
  const sort = params.get("redosled") ?? "";
  const page = Number(params.get("strana"));
  return {
    status: isProductStatus(status) ? status : null,
    search: params.get("pretraga") ?? "",
    category: params.get("kategorija") ?? "",
    stock: stock === "na-stanju" || stock === "rasprodato" ? stock : "",
    sort: SORTS.some((option) => option.value === sort) ? sort : "",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** Filters -> the address's ?..., leaving out what's at its default so links stay short. */
export function writeFilters(filters: ProductFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.search) params.set("pretraga", filters.search);
  if (filters.category) params.set("kategorija", filters.category);
  if (filters.stock) params.set("zalihe", filters.stock);
  if (filters.sort) params.set("redosled", filters.sort);
  if (filters.page > 1) params.set("strana", String(filters.page));
  return params;
}

/** Filters -> the list endpoint's query (StaffProductFilter in backend/catalog/filters.py). */
export function toApiQuery(filters: ProductFilters) {
  return {
    status: filters.status ?? undefined,
    search: filters.search || undefined,
    category: filters.category || undefined,
    in_stock: filters.stock === "" ? undefined : filters.stock === "na-stanju",
    ordering: SORTS.find((option) => option.value === filters.sort)?.ordering,
    page: filters.page,
  };
}

/** Whether anything narrows the list (the status tab and the sort order don't count). */
export function hasFilters(filters: ProductFilters) {
  return Boolean(filters.search || filters.category || filters.stock);
}
