import { Route, Routes } from "react-router";

import { RequirePermission } from "../auth/RequirePermission";

import { NewProductPage } from "./NewProductPage";
import { ProductEditPage } from "./ProductEditPage";
import { ProductPage } from "./ProductPage";
import { ProductsPage } from "./ProductsPage";

/** Everything under /proizvodi. */
export function ProductsRoutes() {
  return (
    <Routes>
      <Route index element={<ProductsPage />} />
      <Route path=":productId" element={<ProductPage />} />
      {/* "novi" is matched before ":productId": React Router ranks a fixed segment above a parameter. */}
      <Route element={<RequirePermission permission="catalog.add_product" />}>
        <Route path="novi" element={<NewProductPage />} />
      </Route>
      {/* The product page shows "Izmeni" only with this permission; a typed address gets the same check. */}
      <Route element={<RequirePermission permission="catalog.change_product" />}>
        <Route path=":productId/izmena" element={<ProductEditPage />} />
      </Route>
    </Routes>
  );
}
