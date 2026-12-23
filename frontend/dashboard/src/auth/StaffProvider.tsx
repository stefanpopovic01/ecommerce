import { useCallback, useEffect, useState, type ReactNode } from "react";

import { api, LOGGED_OUT_EVENT } from "../lib/api/client";
import { queryClient } from "../lib/api/query";

import { StaffContext, type StaffState } from "./staff";

/**
 * After a logout, drop everything the panel loaded (orders, customers…). Otherwise the next
 * person to log in on this browser would briefly see the previous one's cached lists, even
 * where their own role doesn't allow it.
 */
function forgetData() {
  queryClient.clear();
}

/** Knows who is logged in, for the whole panel. Asks the API once when the panel opens. */
export function StaffProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StaffState>({ status: "loading" });

  const reload = useCallback(async () => {
    try {
      const { data, response } = await api.GET("/api/staff/me/");
      if (data) {
        setState({ status: "staff", staff: data });
      } else if (response.status === 401) {
        setState({ status: "logged-out" });
      } else if (response.status === 403) {
        setState({ status: "not-staff" });
      } else {
        setState({ status: "unreachable" }); // a 500 from Django, or a proxy error
      }
    } catch {
      setState({ status: "unreachable" }); // no answer at all: Django down, or no network
    }
  }, []);

  const logOut = useCallback(async () => {
    // Clears both cookies on the API's side. Even if this request fails, the panel
    // forgets the user; the cookies then simply expire (10 minutes, 14 days).
    await api.POST("/api/auth/token/logout/").catch(() => undefined);
    forgetData();
    setState({ status: "logged-out" });
  }, []);

  useEffect(() => {
    // reload() sets state only after its await, when the answer arrives, never during
    // the effect itself; the linter can't see through the function call.
    // oxlint-disable-next-line react/set-state-in-effect
    void reload();
  }, [reload]);

  // The client found the login gone mid-session (password changed, account deactivated,
  // 14 days passed): show the login page instead of a panel whose every request fails.
  useEffect(() => {
    const onLoggedOut = () => {
      forgetData();
      setState({ status: "logged-out" });
    };
    window.addEventListener(LOGGED_OUT_EVENT, onLoggedOut);
    return () => window.removeEventListener(LOGGED_OUT_EVENT, onLoggedOut);
  }, []);

  return <StaffContext value={{ state, reload, logOut }}>{children}</StaffContext>;
}
