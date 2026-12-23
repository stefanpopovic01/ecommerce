import { useQuery } from "@tanstack/react-query";

import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";

/**
 * Order value today, this week, this month, per day, and the cash still with couriers.
 * Under ["orders", ...] so an order action can refresh it along with the list and counts.
 */
export function useOrderStats() {
  return useQuery({
    queryKey: ["orders", "stats"],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/orders/stats/");
      if (!data) throw new ApiError(response.status);
      return data;
    },
  });
}

/** Variants at or below their low-stock threshold, emptiest first (the first page is enough here). */
export function useLowStock() {
  return useQuery({
    queryKey: ["stock", "low"],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/stock/low/");
      if (!data) throw new ApiError(response.status);
      return data;
    },
  });
}
