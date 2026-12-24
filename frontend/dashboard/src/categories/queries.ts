import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";
import type { components } from "../lib/api/schema";
import type { Category } from "../products/categories";

export type CategoryChanges = components["schemas"]["PatchedStaffCategory"];
export type NewCategory = Pick<Category, "name" | "slug" | "description" | "parent" | "image" | "sort_order">;

/**
 * After any change: the category list (this page, the product filter and the product form
 * share it) and the products, whose rows show their category's name.
 */
function categoriesChanged(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ["products"] });
  return queryClient.invalidateQueries({ queryKey: ["categories"] });
}

export function useCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (category: NewCategory) => {
      const { data, response, error } = await api.POST("/api/staff/categories/", {
        // The schema uses one type for the request and the answer, so it lists id, counts and
        // dates as required here too. The server sets them and ignores them if sent.
        body: category as Category,
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: () => categoriesChanged(queryClient),
  });
}

export function useUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: CategoryChanges }) => {
      const { data, response, error } = await api.PATCH("/api/staff/categories/{id}/", {
        params: { path: { id } },
        body: changes,
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: () => categoriesChanged(queryClient),
  });
}

export function useDeleteCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { response, error } = await api.DELETE("/api/staff/categories/{id}/", { params: { path: { id } } });
      if (!response.ok) throw new ApiError(response.status, error);
    },
    onSuccess: () => categoriesChanged(queryClient),
    // Refused (it got products or subcategories meanwhile) or already gone: reload, so the
    // page and the dialog show how things are now.
    onError: () => categoriesChanged(queryClient),
  });
}

/** Set the order of one level. The answer is the whole list, so it replaces what the page has. */
export function useReorderCategories() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { parent: string | null; category_ids: string[] }) => {
      const { data, response, error } = await api.POST("/api/staff/categories/reorder/", { body });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: (categories) => {
      queryClient.setQueryData(["categories"], categories);
    },
    // Someone else changed the level meanwhile (400): reload, so the next try sends the right list.
    onError: () => categoriesChanged(queryClient),
  });
}
