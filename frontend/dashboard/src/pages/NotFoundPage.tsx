import { Link } from "react-router";

import { HOME_PATH } from "../paths";

export function NotFoundPage() {
  return (
    <main className="screen">
      <h1>Ova stranica ne postoji</h1>
      <Link to={HOME_PATH}>Na početnu</Link>
    </main>
  );
}
