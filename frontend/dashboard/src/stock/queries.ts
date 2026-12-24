import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";
import type { components } from "../lib/api/schema";

import { toApiQuery, type StockFilters } from "./filters";

export type StockRow = components["schemas"]["StaffStockRow"];

/**
 * One page of the stock list. Under ["stock"], like the home page's "Pri kraju", so a
 * stock change anywhere in the panel loads both again.
 */
export function useStock(filters: StockFilters) {
  return useQuery({
    queryKey: ["stock", "list", filters],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/stock/", { params: { query: toApiQuery(filters) } });
      if (!data) throw new ApiError(response.status);
      return data;
    },
    placeholderData: keepPreviousData, // the old page stays (dimmed) while the next loads
  });
}
