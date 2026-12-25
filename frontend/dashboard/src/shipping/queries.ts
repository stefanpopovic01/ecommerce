import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { api } from "../lib/api/client";
import { ApiError } from "../lib/api/query";
import type { components } from "../lib/api/schema";

export type ShippingMethod = components["schemas"]["StaffShippingMethod"];
export type Courier = components["schemas"]["Courier"];
/** What the form sends: the editable fields, any of them. */
export type MethodChanges = Partial<
  Pick<
    ShippingMethod,
    | "name"
    | "description"
    | "estimated_days_min"
    | "estimated_days_max"
    | "price"
    | "free_over"
    | "requires_address"
    | "courier"
    | "is_active"
    | "sort_order"
  >
>;

/** Every method, switched-off ones included, in checkout's order (not paged: a shop has a few). */
export function useShippingMethods() {
  return useQuery({
    queryKey: ["shipping", "list"],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/shipping-methods/");
      if (!data) throw new ApiError(response.status);
      return data;
    },
  });
}

/** The couriers this deployment has. Only "manual" until one is integrated. */
export function useCouriers() {
  return useQuery({
    queryKey: ["shipping", "couriers"],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/staff/shipping-methods/couriers/");
      if (!data) throw new ApiError(response.status);
      return data;
    },
    staleTime: Infinity, // set per deployment: it doesn't change while the panel is open
  });
}

function methodsChanged(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: ["shipping", "list"] });
}

export function useCreateShippingMethod() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (method: MethodChanges) => {
      const { data, response, error } = await api.POST("/api/staff/shipping-methods/", {
        // The schema uses one type for the request and the answer, so it lists id and dates
        // as required here too. The server sets them and ignores them if sent.
        body: method as ShippingMethod,
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: () => methodsChanged(queryClient),
  });
}

export function useUpdateShippingMethod() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: MethodChanges }) => {
      const { data, response, error } = await api.PATCH("/api/staff/shipping-methods/{id}/", {
        params: { path: { id } },
        // The schema marks courier as required even here (it has a default, and requests and
        // answers share one type). A PATCH needs only what changed; the server allows that.
        body: changes as components["schemas"]["PatchedStaffShippingMethod"],
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: () => methodsChanged(queryClient),
  });
}

/** Set the order of all methods. The answer is the whole list, so it replaces what the page has. */
export function useReorderShippingMethods() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (methodIds: string[]) => {
      const { data, response, error } = await api.POST("/api/staff/shipping-methods/reorder/", {
        body: { method_ids: methodIds },
      });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: (methods) => queryClient.setQueryData(["shipping", "list"], methods),
    // Someone added one meanwhile (400): reload, so the next try sends the right list.
    onError: () => methodsChanged(queryClient),
  });
}
