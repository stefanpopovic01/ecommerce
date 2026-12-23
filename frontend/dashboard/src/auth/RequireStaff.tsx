import { Navigate, Outlet, useLocation } from "react-router";

import { loginHref } from "../paths";

import { LoadingScreen, NoAccessScreen, UnreachableScreen } from "./screens";
import { useStaff } from "./staff";

/**
 * Wraps every panel page: only a logged-in staff member gets past it. Anyone else is
 * sent to the login page, which brings them back here afterwards (?posle=).
 */
export function RequireStaff() {
  const { state } = useStaff();
  const location = useLocation();

  switch (state.status) {
    case "loading":
      return <LoadingScreen />;
    case "unreachable":
      return <UnreachableScreen />;
    case "not-staff":
      return <NoAccessScreen />;
    case "logged-out":
      return <Navigate to={loginHref(location.pathname + location.search)} replace />;
    case "staff":
      return <Outlet />;
  }
}
