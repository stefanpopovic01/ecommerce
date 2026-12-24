import { Route, Routes } from "react-router";

import { RequirePermission } from "../auth/RequirePermission";

import { EditDiscountPage, NewDiscountPage } from "./DiscountForm";
import { DiscountPage } from "./DiscountPage";
import { DiscountsPage } from "./DiscountsPage";

/** Everything under /popusti. */
export function DiscountsRoutes() {
  return (
    <Routes>
      <Route index element={<DiscountsPage />} />
      <Route path=":codeId" element={<DiscountPage />} />
      {/* "novi" is matched before ":codeId": React Router ranks a fixed segment above a parameter. */}
      <Route element={<RequirePermission permission="discounts.add_discountcode" />}>
        <Route path="novi" element={<NewDiscountPage />} />
      </Route>
      <Route element={<RequirePermission permission="discounts.change_discountcode" />}>
        <Route path=":codeId/izmena" element={<EditDiscountPage />} />
      </Route>
    </Routes>
  );
}
