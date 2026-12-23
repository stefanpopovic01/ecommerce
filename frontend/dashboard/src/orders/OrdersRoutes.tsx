import { Route, Routes } from "react-router";

import { OrderPage } from "./OrderPage";
import { OrdersPage } from "./OrdersPage";
import { PackingSlip } from "./PackingSlip";

/** Everything under /porudzbine. */
export function OrdersRoutes() {
  return (
    <Routes>
      <Route index element={<OrdersPage />} />
      <Route path=":orderNumber" element={<OrderPage />} />
      <Route path=":orderNumber/stampa" element={<PackingSlip />} />
    </Routes>
  );
}
