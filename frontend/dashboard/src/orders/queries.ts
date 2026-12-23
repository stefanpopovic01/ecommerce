import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";

import { toApiQuery, type OrderFilters } from "./filters";

// Orders arrive while staff work: while the panel is open, ask again every minute (and,
// by TanStack Query's default, whenever the tab comes back into focus).
const REFRESH_EVERY = 60_000;

/** One page of the order list, for these filters. */
export function useOrders(filters: OrderFilters) {
  return useQuery({
    queryKey: ["orders", "list", filters],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/orders/", { params: { query: toApiQuery(filters) } });
      if (!data) throw new ApiError(response.status);
      return data;
    },
    // While the next page or filter loads, keep showing the previous rows (dimmed)
    // instead of emptying the table.
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_EVERY,
  });
}

/** The counts on the tabs (GET /api/staff/orders/summary/). */
export function useOrderSummary() {
  return useQuery({
    queryKey: ["orders", "summary"],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/orders/summary/");
      if (!data) throw new ApiError(response.status);
      return data;
    },
    refetchInterval: REFRESH_EVERY,
  });
}

/** One order, with its items, history, shipments and payments. */
export function useOrder(orderNumber: string) {
  return useQuery({
    queryKey: ["orders", "detail", orderNumber],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/orders/{order_number}/", {
        params: { path: { order_number: orderNumber } },
      });
      if (!data) throw new ApiError(response.status);
      return data;
    },
  });
}
