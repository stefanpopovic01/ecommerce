/**
 * The order list's filters live in the address (/porudzbine?status=pending&pretraga=ana),
 * not only in React state: refresh, the back button and a link sent to a colleague all
 * show the same list. These two functions translate between the address and the API.
 */
import { isOrderStatus, type OrderStatus } from "./labels";

export type OrderFilters = {
  status: OrderStatus | null; // null: every status
  search: string;
  from: string; // "2026-12-01", or "" for no limit
  to: string;
  missingReceipt: boolean;
  page: number;
};

/** The address's ?... -> filters. Anything unknown or malformed is simply ignored. */
export function readFilters(params: URLSearchParams): OrderFilters {
  const status = params.get("status");
  const page = Number(params.get("strana"));
  return {
    status: isOrderStatus(status) ? status : null,
    search: params.get("pretraga") ?? "",
    from: params.get("od") ?? "",
    to: params.get("do") ?? "",
    missingReceipt: params.get("bez_racuna") === "1",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** Filters -> the address's ?..., leaving out what's at its default so links stay short. */
export function writeFilters(filters: OrderFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.search) params.set("pretraga", filters.search);
  if (filters.from) params.set("od", filters.from);
  if (filters.to) params.set("do", filters.to);
  if (filters.missingReceipt) params.set("bez_racuna", "1");
  if (filters.page > 1) params.set("strana", String(filters.page));
  return params;
}

/** Filters -> the list endpoint's query (StaffOrderFilter in backend/orders/staff_views.py). */
export function toApiQuery(filters: OrderFilters) {
  return {
    status: filters.status ?? undefined,
    search: filters.search || undefined,
    created_from: filters.from || undefined,
    created_to: filters.to || undefined,
    missing_receipt: filters.missingReceipt || undefined,
    page: filters.page,
  };
}

export function hasFilters(filters: OrderFilters) {
  return Boolean(filters.search || filters.from || filters.to || filters.missingReceipt);
}
