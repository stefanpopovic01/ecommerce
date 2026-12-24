import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";
import type { components } from "../lib/api/schema";

export type DiscountCode = components["schemas"]["StaffDiscountCode"];
export type DiscountType = components["schemas"]["StaffDiscountCodeTypeEnum"];
export type DiscountChanges = components["schemas"]["PatchedStaffDiscountCode"];
export type DiscountUsage = components["schemas"]["DiscountUsage"];

/** What the list shows: the tab (null = every code), the search box and the page. */
export type DiscountFilters = { active: boolean | null; search: string; page: number };

export function useDiscountCodes(filters: DiscountFilters) {
  return useQuery({
    queryKey: ["discounts", "list", filters],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/discount-codes/", {
        params: {
          query: {
            is_active: filters.active ?? undefined,
            search: filters.search || undefined,
            page: filters.page,
          },
        },
      });
      if (!data) throw new ApiError(response.status);
      return data;
    },
    placeholderData: keepPreviousData,
  });
}

export function useDiscountCode(id: string) {
  return useQuery({
    queryKey: ["discounts", "detail", id],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/discount-codes/{id}/", { params: { path: { id } } });
      if (!data) throw new ApiError(response.status);
      return data;
    },
  });
}

/** The orders that used the code, newest first, cancelled ones included. */
export function useDiscountUsages(id: string, page: number) {
  return useQuery({
    queryKey: ["discounts", "usages", id, page],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/discount-codes/{id}/usages/", {
        params: { path: { id }, query: { page } },
      });
      if (!data) throw new ApiError(response.status);
      return data;
    },
    placeholderData: keepPreviousData,
  });
}

export function useCreateDiscountCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (code: DiscountChanges) => {
      const { data, response, error } = await api.POST("/api/staff/discount-codes/", {
        // The schema uses one type for the request and the answer, so it lists id, counts and
        // dates as required here too. The server sets them and ignores them if sent.
        body: code as DiscountCode,
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["discounts", "list"] }),
  });
}

export function useUpdateDiscountCode(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (changes: DiscountChanges) => {
      const { data, response, error } = await api.PATCH("/api/staff/discount-codes/{id}/", {
        params: { path: { id } },
        body: changes,
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: (code) => {
      // The answer is the saved code, counts included: the page shows it without asking again.
      queryClient.setQueryData(["discounts", "detail", id], code);
      void queryClient.invalidateQueries({ queryKey: ["discounts", "list"] });
    },
  });
}

export function useDeleteDiscountCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { response, error } = await api.DELETE("/api/staff/discount-codes/{id}/", { params: { path: { id } } });
      if (!response.ok) throw new ApiError(response.status, error);
    },
    // Its page isn't reloaded (it would only find a 404): the page goes to the list next.
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: ["discounts", "detail", id] });
      queryClient.removeQueries({ queryKey: ["discounts", "usages", id] });
      void queryClient.invalidateQueries({ queryKey: ["discounts", "list"] });
    },
    // 409: someone used it meanwhile. Reload the page, so it shows the use and hides "Obriši".
    onError: (_, id) => queryClient.invalidateQueries({ queryKey: ["discounts", "detail", id] }),
  });
}
