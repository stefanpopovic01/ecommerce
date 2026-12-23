import { Outlet } from "react-router";

import { PageHeader } from "../components/PageHeader";

import { useCan } from "./staff";

/**
 * Wraps a section's pages: without its permission, a short explanation instead of a
 * page whose every request the API would refuse (403). Someone can still type the
 * address; the menu just doesn't offer it.
 */
export function RequirePermission({ permission }: { permission: string }) {
  const can = useCan();
  if (can(permission)) return <Outlet />;
  return (
    <>
      <PageHeader title="Nemate pristup ovoj stranici" />
      <p>Vaša uloga ne uključuje ovaj deo panela. Ako Vam je potreban, javite se administratoru.</p>
    </>
  );
}
