import { PageHeader } from "../components/PageHeader";

// For the sections not built yet, so the menu works now. Steps 4–6 replace them.
export function PlaceholderPage({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <p>Ova stranica dolazi uskoro.</p>
    </>
  );
}
