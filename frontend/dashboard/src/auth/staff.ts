import { createContext, useContext } from "react";

import type { components } from "../lib/api/schema";

export type Staff = components["schemas"]["StaffMe"];

/**
 * What GET /api/staff/me/ said about whoever has this browser open:
 *   loading      the first answer hasn't come yet
 *   staff        200: a staff member, with their groups and permissions
 *   logged-out   401: nobody is logged in (the client already tried one refresh)
 *   not-staff    403: logged in, but as a customer; the panel isn't for them
 *   unreachable  no answer or a server error: the API is down, not the login
 */
export type StaffState =
  | { status: "loading" }
  | { status: "staff"; staff: Staff }
  | { status: "logged-out" }
  | { status: "not-staff" }
  | { status: "unreachable" };

type StaffContextValue = {
  state: StaffState;
  /** Ask the API again (after logging in, or "Pokušajte ponovo"). */
  reload: () => Promise<void>;
  logOut: () => Promise<void>;
};

export const StaffContext = createContext<StaffContextValue | null>(null);

export function useStaff() {
  const value = useContext(StaffContext);
  if (!value) throw new Error("useStaff must be used inside StaffProvider.");
  return value;
}

/**
 * can("orders.manage_orders"): may the logged-in staff member do this? Used to hide
 * menu items and buttons they couldn't use. Only for convenience: the API checks every
 * permission again, so a hidden button is never the protection. A superuser's list
 * already holds every permission (the backend sends get_all_permissions()).
 */
export function useCan() {
  const { state } = useStaff();
  return (permission: string) => state.status === "staff" && state.staff.permissions.includes(permission);
}
