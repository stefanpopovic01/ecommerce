import { BrowserRouter, Route, Routes } from "react-router";

import { RequirePermission } from "./auth/RequirePermission";
import { RequireStaff } from "./auth/RequireStaff";
import { StaffProvider } from "./auth/StaffProvider";
import { SECTIONS } from "./layout/menu";
import { PanelLayout } from "./layout/PanelLayout";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { PlaceholderPage } from "./pages/PlaceholderPage";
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
            <Route element={<PanelLayout />}>
              <Route index element={<HomePage />} />
              {/* Each section behind its permission, from the same list as the menu.
                  The placeholders are replaced section by section in steps 4–6. */}
              {SECTIONS.map((section) => (
                <Route key={section.path} element={<RequirePermission permission={section.permission} />}>
                  <Route path={`${section.path}/*`} element={<PlaceholderPage title={section.label} />} />
                </Route>
              ))}
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </StaffProvider>
  );
}
