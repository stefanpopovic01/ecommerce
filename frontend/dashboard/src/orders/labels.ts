import type { components } from "../lib/api/schema";

export type OrderStatus = components["schemas"]["OrderStatusEnum"];
export type PaymentStatus = components["schemas"]["PaymentStatusEnum"];

/** One order's status, as a label next to it. */
export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Nova",
  confirmed: "Potvrđena",
  packed: "Spakovana",
  shipped: "Poslata",
  delivered: "Isporučena",
  cancelled: "Otkazana",
  returned: "Vraćena",
};

/** The list's tabs, in the order an order moves through them. */
export const STATUS_TABS: { status: OrderStatus; label: string }[] = [
  { status: "pending", label: "Nove" },
  { status: "confirmed", label: "Potvrđene" },
  { status: "packed", label: "Spakovane" },
  { status: "shipped", label: "Poslate" },
  { status: "delivered", label: "Isporučene" },
  { status: "cancelled", label: "Otkazane" },
  { status: "returned", label: "Vraćene" },
];

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Nije plaćeno",
  paid: "Plaćeno",
  refunded: "Refundirano",
};

export function isOrderStatus(value: string | null): value is OrderStatus {
  return value !== null && value in STATUS_LABELS;
}
