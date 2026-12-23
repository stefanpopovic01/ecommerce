import { Link, Route, Routes, useParams } from "react-router";

import { PageHeader } from "../components/PageHeader";

import { OrdersPage } from "./OrdersPage";

/** Everything under /porudzbine. */
export function OrdersRoutes() {
  return (
    <Routes>
      <Route index element={<OrdersPage />} />
      <Route path=":orderNumber" element={<OrderPlaceholder />} />
    </Routes>
  );
}

// The order page arrives in the next step (4b).
function OrderPlaceholder() {
  const { orderNumber } = useParams();
  return (
    <>
      <PageHeader title={`Porudžbina ${orderNumber}`} />
      <p>
        Detalji porudžbine dolaze uskoro. <Link to="..">Nazad na porudžbine</Link>
      </p>
    </>
  );
}
