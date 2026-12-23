import { BrowserRouter, Route, Routes } from "react-router";

import { RequireStaff } from "./auth/RequireStaff";
import { StaffProvider } from "./auth/StaffProvider";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { LOGIN_PATH } from "./paths";

export default function App() {
  return (
    <StaffProvider>
      <BrowserRouter>
        <Routes>
          <Route path={LOGIN_PATH} element={<LoginPage />} />
          {/* Everything else is for staff only, the 404 page included: an outsider
              shouldn't learn which panel addresses exist. */}
          <Route element={<RequireStaff />}>
            <Route index element={<HomePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </StaffProvider>
  );
}
