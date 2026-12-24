import type { components } from "../lib/api/schema";

export type ProductStatus = components["schemas"]["ProductStatusEnum"];

/** One product's status, as a label next to it. */
export const STATUS_LABELS: Record<ProductStatus, string> = {
  active: "Aktivan",
  draft: "Nacrt",
  archived: "Arhiviran",
};

/** The list's tabs. Active first: it's what the shop shows. */
export const STATUS_TABS: { status: ProductStatus; label: string }[] = [
  { status: "active", label: "Aktivni" },
  { status: "draft", label: "Nacrti" },
  { status: "archived", label: "Arhivirani" },
];

export function isProductStatus(value: string | null): value is ProductStatus {
  return value !== null && value in STATUS_LABELS;
}

/** Why stock changed (StockMovement.Reason in backend/catalog/models.py). */
export const REASON_LABELS: Record<components["schemas"]["ReasonEnum"], string> = {
  received: "Prijem robe",
  sale: "Poslato kupcu",
  reservation: "Rezervisano za porudžbinu",
  release: "Rezervacija oslobođena",
  return: "Vraćeno na stanje",
  correction: "Popis",
};
