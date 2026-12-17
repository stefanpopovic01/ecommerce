"use client";

import { useEffect, useState } from "react";

import { browserApi } from "@/lib/api/browser";
import type { components } from "@/lib/api/schema";

type OrderSummary = components["schemas"]["OrderList"];

type Orders = {
  orders: OrderSummary[] | null; // null while the first page loads
  count: number;
  failed: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  loadMore: () => void;
};

/**
 * The logged-in customer's orders, newest first, 25 to a page (the API's page size).
 * Starts once there's a user; loadMore() adds the next page under the ones shown.
 */
export function useCustomerOrders(loggedIn: boolean): Orders {
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    if (!loggedIn) return;
    let cancelled = false;
    browserApi
      .GET("/api/orders/", { params: { query: { page } } })
      .then(({ data }) => {
        if (cancelled) return;
        if (data) {
          setOrders((shown) => (page === 1 ? data.results : [...(shown ?? []), ...data.results]));
          setCount(data.count);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingMore(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loggedIn, page]);

  return {
    orders,
    count,
    failed,
    loadingMore,
    hasMore: orders !== null && orders.length < count,
    loadMore: () => {
      if (loadingMore) return;
      setLoadingMore(true);
      setPage((current) => current + 1);
    },
  };
}
