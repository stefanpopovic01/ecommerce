/**
 * An order's page addresses and what its status means to the customer. The backend's
 * emails link to the same addresses (GUEST_ORDER_PATH in orders/emails.py): change both.
 */
import type { components } from "@/lib/api/schema";

export type GuestOrder = components["schemas"]["GuestOrder"];
export type CustomerOrder = components["schemas"]["Order"];
/** Either kind: a guest's (no phone, email masked) or a logged-in customer's own. */
export type ShownOrder = GuestOrder | CustomerOrder;
type Status = NonNullable<GuestOrder["status"]>;

/** A guest's order: the token goes after #, so it never reaches a server log. */
export function guestOrderHref(token: string) {
  return `/porudzbina#${token}`;
}

/** A logged-in customer's order page (comes with the account). */
export function customerOrderHref(orderNumber: string) {
  return `/nalog/porudzbine/${orderNumber}`;
}

export type OrderAddress = {
  full_name?: string;
  line1?: string;
  line2?: string;
  postal_code?: string;
  city?: string;
};

/** The address snapshot on the order; the schema leaves its shape open. Empty for pickup. */
export function readAddress(value: unknown): OrderAddress | null {
  if (!value || typeof value !== "object") return null;
  const address = value as OrderAddress;
  return address.line1 ? address : null;
}

/** The steps an order goes through. Pickup orders are never shipped: packed means ready. */
export function orderSteps(pickup: boolean): { status: Status; label: string }[] {
  return pickup
    ? [
        { status: "pending", label: "Primljena" },
        { status: "confirmed", label: "Potvrđena" },
        { status: "packed", label: "Spremna za preuzimanje" },
        { status: "delivered", label: "Preuzeta" },
      ]
    : [
        { status: "pending", label: "Primljena" },
        { status: "confirmed", label: "Potvrđena" },
        { status: "packed", label: "Spakovana" },
        { status: "shipped", label: "Poslata" },
        { status: "delivered", label: "Isporučena" },
      ];
}

/** The page's heading and the line under it: the same page right after ordering and weeks later. */
export function orderHeadline(status: Status, pickup: boolean) {
  switch (status) {
    case "pending":
      return { title: "Hvala, porudžbina je primljena", text: "Uskoro Vas zovemo da je potvrdimo." };
    case "confirmed":
      return {
        title: "Porudžbina je potvrđena",
        text: pickup ? "Pripremamo je i javićemo Vam kada bude spremna za preuzimanje." : "Pripremamo je za slanje.",
      };
    case "packed":
      return pickup
        ? { title: "Porudžbina je spremna za preuzimanje", text: "Možete je preuzeti u radnji." }
        : { title: "Porudžbina je spakovana", text: "Uskoro je predajemo kuriru." };
    case "shipped":
      return { title: "Porudžbina je poslata", text: "Kurir će Vas pozvati pre dostave." };
    case "delivered":
      return { title: pickup ? "Porudžbina je preuzeta" : "Porudžbina je isporučena", text: "Hvala na kupovini." };
    case "cancelled":
      return { title: "Porudžbina je otkazana", text: "Ako imate pitanja o otkazivanju, pišite nam." };
    case "returned":
      return { title: "Porudžbina je vraćena", text: "Ako imate pitanja o povraćaju, pišite nam." };
  }
}

export function paymentText(status: GuestOrder["payment_status"]) {
  switch (status) {
    case "paid":
      return "Plaćeno pouzećem.";
    case "refunded":
      return "Novac je vraćen.";
    default:
      return "Plaćanje pouzećem, pri preuzimanju.";
  }
}

/** The status in one word, for the list of a customer's orders. */
export function statusLabel(status: Status | undefined) {
  switch (status) {
    case "confirmed":
      return "Potvrđena";
    case "packed":
      return "Spakovana";
    case "shipped":
      return "Poslata";
    case "delivered":
      return "Isporučena";
    case "cancelled":
      return "Otkazana";
    case "returned":
      return "Vraćena";
    default:
      return "Primljena";
  }
}
