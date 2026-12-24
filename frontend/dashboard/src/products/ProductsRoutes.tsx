import { Route, Routes } from "react-router";

import { PlaceholderPage } from "../pages/PlaceholderPage";
import { ProductsPage } from "./ProductsPage";

/** Everything under /proizvodi. The product page comes in the next step. */
export function ProductsRoutes() {
  return (
    <Routes>
      <Route index element={<ProductsPage />} />
      <Route path=":productId" element={<PlaceholderPage title="Proizvod" />} />
    </Routes>
  );
}
