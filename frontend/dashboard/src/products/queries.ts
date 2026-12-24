import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";

import { toApiQuery, type ProductFilters } from "./filters";

/** One page of the product list, for these filters. */
export function useProducts(filters: ProductFilters) {
  return useQuery({
    queryKey: ["products", "list", filters],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/products/", { params: { query: toApiQuery(filters) } });
      if (!data) throw new ApiError(response.status);
      return data;
    },
    // While the next page or filter loads, keep showing the previous rows (dimmed).
    placeholderData: keepPreviousData,
  });
}

/** Every category (the API doesn't page them: a shop has a handful). */
export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/categories/");
      if (!data) throw new ApiError(response.status);
      return data;
    },
    staleTime: 5 * 60_000, // they rarely change; the dropdown needn't ask every time
  });
}
