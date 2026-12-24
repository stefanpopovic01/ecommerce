import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";
import type { components } from "../lib/api/schema";

export type Collection = components["schemas"]["StaffCollection"];
export type CollectionChanges = components["schemas"]["PatchedStaffCollection"];
export type NewCollection = Pick<
  Collection,
  "name" | "slug" | "description" | "is_active" | "show_on_home" | "sort_order"
>;
export type CollectionItem = components["schemas"]["StaffCollectionProduct"];

/** Every collection, in order (the API doesn't page them: a shop has a handful). */
export function useCollections() {
  return useQuery({
    queryKey: ["collections", "list"],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/collections/");
      if (!data) throw new ApiError(response.status);
      return data;
    },
  });
}

export function useCollection(id: string) {
  return useQuery({
    queryKey: ["collections", "detail", id],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/collections/{id}/", { params: { path: { id } } });
      if (!data) throw new ApiError(response.status);
      return data;
    },
  });
}

/** A collection's products, in the order the shop shows them. */
export function useCollectionProducts(id: string) {
  return useQuery({
    queryKey: ["collections", "products", id],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/collections/{id}/products/", {
        params: { path: { id } },
      });
      if (!data) throw new ApiError(response.status);
      return data;
    },
  });
}

/** Products matching a search, for adding to a collection (the product list's first page). */
export function useProductSearch(search: string) {
  return useQuery({
    queryKey: ["products", "list", { search, forCollection: true }],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/products/", { params: { query: { search } } });
      if (!data) throw new ApiError(response.status);
      return data;
    },
    enabled: search !== "",
    placeholderData: keepPreviousData,
  });
}

function collectionsChanged(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: ["collections"] });
}

export function useCreateCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (collection: NewCollection) => {
      const { data, response, error } = await api.POST("/api/staff/collections/", {
        // The schema uses one type for the request and the answer, so it lists id, count and
        // dates as required here too. The server sets them and ignores them if sent.
        body: collection as Collection,
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: () => collectionsChanged(queryClient),
  });
}

export function useUpdateCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: CollectionChanges }) => {
      const { data, response, error } = await api.PATCH("/api/staff/collections/{id}/", {
        params: { path: { id } },
        body: changes,
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: () => collectionsChanged(queryClient),
  });
}

export function useDeleteCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { response, error } = await api.DELETE("/api/staff/collections/{id}/", { params: { path: { id } } });
      if (!response.ok) throw new ApiError(response.status, error);
    },
    // Its own page isn't reloaded (it would only find a 404): the page goes to the list next.
    onSuccess: (_, id) => {
      // Out of the list at once, so the list page doesn't show it until its reload arrives.
      queryClient.setQueryData<Collection[]>(["collections", "list"], (list) =>
        list?.filter((collection) => collection.id !== id),
      );
      queryClient.removeQueries({ queryKey: ["collections", "detail", id] });
      queryClient.removeQueries({ queryKey: ["collections", "products", id] });
      void queryClient.invalidateQueries({ queryKey: ["collections", "list"] });
    },
  });
}

/** Set the order of all collections. The answer is the whole list, so it replaces what the page has. */
export function useReorderCollections() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (collectionIds: string[]) => {
      const { data, response, error } = await api.POST("/api/staff/collections/reorder/", {
        body: { collection_ids: collectionIds },
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: (collections) => queryClient.setQueryData(["collections", "list"], collections),
    // Someone added or deleted one meanwhile (400): reload, so the next try sends the right list.
    onError: () => collectionsChanged(queryClient),
  });
}

/**
 * Replace a collection's products with this list, in this order: adding, removing and
 * moving all send the whole list. The answer is the new list.
 */
export function useSetCollectionProducts(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (productIds: string[]) => {
      const { data, response, error } = await api.POST("/api/staff/collections/{id}/products/", {
        params: { path: { id } },
        body: { product_ids: productIds },
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: (items) => {
      queryClient.setQueryData(["collections", "products", id], items);
      // The product count on the list and the page header.
      void queryClient.invalidateQueries({ queryKey: ["collections", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["collections", "detail", id] });
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ["collections", "products", id] }),
  });
}
