"use client";

import { useCallback, useEffect, useState } from "react";

import { browserApi } from "@/lib/api/browser";
import type { components } from "@/lib/api/schema";

export type SavedAddress = components["schemas"]["Address"];

/**
 * The logged-in customer's saved addresses (at most 10, so the API's first page has them
 * all), defaults first. null while loading, and for a guest.
 */
export function useSavedAddresses(loggedIn: boolean) {
  const [addresses, setAddresses] = useState<SavedAddress[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0); // raised to load again after a change

  useEffect(() => {
    if (!loggedIn) return;
    let cancelled = false;
    browserApi
      .GET("/api/auth/addresses/")
      .then(({ data }) => {
        if (cancelled) return;
        if (data) setAddresses(data.results);
        else setFailed(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [loggedIn, round]);

  const reload = useCallback(() => setRound((value) => value + 1), []);
  return { addresses, failed, reload };
}

/** The address to start checkout with: the chosen default, else the newest one. */
export function defaultAddress(addresses: SavedAddress[] | null, kind: "shipping" | "billing") {
  if (!addresses || addresses.length === 0) return null;
  const flag = kind === "shipping" ? "is_default_shipping" : "is_default_billing";
  return addresses.find((address) => address[flag]) ?? addresses[0];
}
