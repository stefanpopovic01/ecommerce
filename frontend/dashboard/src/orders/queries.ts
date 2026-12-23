import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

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

const ACTION_PATHS = {
  confirm: "/api/staff/orders/{order_number}/confirm/",
  pack: "/api/staff/orders/{order_number}/pack/",
  ship: "/api/staff/orders/{order_number}/ship/",
  deliver: "/api/staff/orders/{order_number}/deliver/",
  return: "/api/staff/orders/{order_number}/return/",
  cancel: "/api/staff/orders/{order_number}/cancel/",
  mark_paid: "/api/staff/orders/{order_number}/mark-paid/",
  mark_refunded: "/api/staff/orders/{order_number}/mark-refunded/",
  fiscal_receipt: "/api/staff/orders/{order_number}/fiscal-receipt/",
  note: "/api/staff/orders/{order_number}/notes/",
} as const;

/**
 * Run one action on an order (confirm, ship, cancel, add a note, change details…). The API
 * answers with the whole updated order, which goes straight into the order page's cache: no
 * second request.
 */
export function useOrderAction(orderNumber: string) {
  const queryClient = useQueryClient();
  const detailKey = ["orders", "detail", orderNumber];

  return useMutation({
    mutationFn: async ({
      action,
      body,
    }: {
      action: keyof typeof ACTION_PATHS | "details";
      body: Record<string, unknown>;
    }) => {
      const params = { path: { order_number: orderNumber } };
      // Each action takes its own fields; actions.ts and EditDetails describe them, the API
      // checks them. Changing details is a PATCH (send what changes), the rest are POSTs.
      const { data, error, response } =
        action === "details"
          ? await api.PATCH("/api/staff/orders/{order_number}/details/", { params, body: body as never })
          : await api.POST(ACTION_PATHS[action], { params, body: body as never });
      if (!data) throw new ApiError(response.status, error);
      return data;
    },
    onSuccess: (order) => {
      queryClient.setQueryData(detailKey, order);
      // The list, the tab counts and the home page's numbers changed too: loaded again when
      // they're next shown.
      void queryClient.invalidateQueries({ queryKey: ["orders", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["orders", "summary"] });
      void queryClient.invalidateQueries({ queryKey: ["orders", "stats"] });
    },
    onError: (error) => {
      // 409: someone else changed the order first. Load it again, so the page (and its
      // buttons) show what it is now.
      if (error instanceof ApiError && error.status === 409)
        void queryClient.invalidateQueries({ queryKey: detailKey });
    },
  });
}
