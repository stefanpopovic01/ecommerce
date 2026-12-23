import { Link } from "react-router";

import { PageHeader } from "../components/PageHeader";
import { HOME_PATH } from "../paths";

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Ova stranica ne postoji" />
      <p>
        Proverite adresu ili se vratite na <Link to={HOME_PATH}>početnu</Link>.
      </p>
    </>
  );
}
