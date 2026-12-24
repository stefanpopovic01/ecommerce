import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";
import type { components } from "../lib/api/schema";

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

export type ProductDetail = components["schemas"]["StaffProductDetail"];
export type Variant = components["schemas"]["StaffVariant"];

/** One product with its variants (and their stock) and photos. */
export function useProduct(productId: string) {
  return useQuery({
    queryKey: ["products", "detail", productId],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/products/{id}/", {
        params: { path: { id: productId } },
      });
      if (!data) throw new ApiError(response.status);
      return data;
    },
  });
}

export type ProductChanges = components["schemas"]["PatchedStaffProductUpdate"];

/**
 * Saving the product's own fields (not variants, stock or photos). The API answers with
 * the whole product, which goes straight into the cache: the product page shows it
 * without loading it again. The lists may show the old name or status, so they reload.
 */
export function useUpdateProduct(productId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (changes: ProductChanges) => {
      const { data, error, response } = await api.PATCH("/api/staff/products/{id}/", {
        params: { path: { id: productId } },
        body: changes,
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: (product) => {
      queryClient.setQueryData(["products", "detail", productId], product);
      void queryClient.invalidateQueries({ queryKey: ["products", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["stock", "low"] }); // "Malo na stanju" names the product
    },
  });
}

/**
 * Receiving goods or correcting the count. Both answer with the updated variant, which
 * replaces the old one in the product already on screen: no second request. The lists
 * that show stock, and this variant's history, are loaded again when next shown.
 */
export function useStockAction(productId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      variantId,
      kind,
      quantity,
      note,
    }: {
      variantId: string;
      kind: "receive" | "adjust";
      quantity: number;
      note: string;
    }) => {
      const params = { path: { id: variantId } };
      const body = { quantity, note };
      const { data, error, response } =
        kind === "receive"
          ? await api.POST("/api/staff/variants/{id}/receive/", { params, body })
          : await api.POST("/api/staff/variants/{id}/adjust/", { params, body });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: (variant) => {
      queryClient.setQueryData<ProductDetail>(["products", "detail", productId], (product) =>
        product
          ? { ...product, variants: product.variants.map((old) => (old.id === variant.id ? variant : old)) }
          : product,
      );
      void queryClient.invalidateQueries({ queryKey: ["products", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["stock", "low"] });
      void queryClient.invalidateQueries({ queryKey: ["variants", variant.id, "history"] });
    },
    onError: (error) => {
      // 400: the count is below what's reserved, which may have grown since the page
      // loaded. Load the product again, so the dialog shows the current numbers.
      if (error instanceof ApiError && error.status === 400)
        void queryClient.invalidateQueries({ queryKey: ["products", "detail", productId] });
    },
  });
}

/** A variant's stock changes, newest first, one API page (25) at a time: "Učitaj još" asks for the next. */
export function useStockHistory(variantId: string) {
  return useInfiniteQuery({
    queryKey: ["variants", variantId, "history"],
    queryFn: async ({ pageParam }) => {
      const { data, response } = await api.GET("/api/staff/variants/{id}/stock-history/", {
        params: { path: { id: variantId }, query: { page: pageParam } },
      });
      if (!data) throw new ApiError(response.status);
      return data;
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage, _pages, lastPageParam) => (lastPage.next ? lastPageParam + 1 : undefined),
  });
}
