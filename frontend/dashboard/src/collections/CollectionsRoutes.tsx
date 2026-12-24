import { Route, Routes } from "react-router";

import { CollectionPage } from "./CollectionPage";
import { CollectionsPage } from "./CollectionsPage";

/** Everything under /kolekcije. */
export function CollectionsRoutes() {
  return (
    <Routes>
      <Route index element={<CollectionsPage />} />
      <Route path=":collectionId" element={<CollectionPage />} />
    </Routes>
  );
}
