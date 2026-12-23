/**
 * Texts for the order page: what the API stores as codes ("cod", "status_changed",
 * "in_transit"), said in Serbian. An unknown code is shown as it is, so a value added in
 * the backend later still appears instead of disappearing.
 */
import type { components } from "../lib/api/schema";

import { PAYMENT_LABELS, STATUS_LABELS, isOrderStatus } from "./labels";

type Schemas = components["schemas"];
export type OrderDetail = Schemas["StaffOrderDetail"];
export type OrderEvent = Schemas["OrderEvent"];

const PAYMENT_METHODS: Record<string, string> = { cod: "Pouzećem", card: "Karticom" };

const SHIPMENT_STATUSES: Record<Schemas["ShipmentStatusEnum"], string> = {
  created: "Kreirana",
  in_transit: "U transportu",
  delivered: "Isporučena",
  returned: "Vraćena",
  cancelled: "Otkazana",
};

const PAYMENT_RECORD_STATUSES: Record<Schemas["PaymentRecordStatusEnum"], string> = {
  pending: "Čeka uplatu",
  succeeded: "Plaćeno",
  failed: "Neuspelo",
  refunded: "Refundirano",
  partially_refunded: "Delimično refundirano",
};

const COURIERS: Record<string, string> = { manual: "Kurir (ručni unos)" };

export const paymentMethodLabel = (code = "") => PAYMENT_METHODS[code] ?? code;
export const shipmentStatusLabel = (code: Schemas["ShipmentStatusEnum"] = "created") => SHIPMENT_STATUSES[code];
export const paymentRecordStatusLabel = (code: Schemas["PaymentRecordStatusEnum"] = "pending") =>
  PAYMENT_RECORD_STATUSES[code];
export const courierLabel = (code: string) => COURIERS[code] ?? code;

function statusLabel(code = "") {
  return isOrderStatus(code) ? STATUS_LABELS[code] : code;
}

function paymentLabel(code = "") {
  return code in PAYMENT_LABELS ? PAYMENT_LABELS[code as keyof typeof PAYMENT_LABELS] : code;
}

/** One line of the history: what happened. The note, if any, is shown below it. */
export function eventTitle(event: OrderEvent) {
  switch (event.type) {
    case "status_changed":
      // The first event of every order: placed at checkout, from nothing to "pending".
      if (!event.from_value) return "Porudžbina je primljena";
      return `Status: ${statusLabel(event.from_value)} → ${statusLabel(event.to_value)}`;
    case "payment_changed":
      return `Plaćanje: ${paymentLabel(event.from_value)} → ${paymentLabel(event.to_value)}`;
    case "shipment_created":
      return "Pošiljka je predata kuriru";
    case "note":
      // Staff notes and the backend's own (a receipt number, changed details) share this type.
      return "Napomena";
  }
}

/**
 * The text under an event's title. Two notes the backend writes are said differently here:
 * "Order placed." repeats the title, and a shipment's "manual: TEST123" names the courier
 * by its code.
 */
export function eventNote(event: OrderEvent) {
  const note = event.note ?? "";
  if (event.type === "status_changed" && !event.from_value) return "";
  if (event.type === "shipment_created") {
    const [courier, ...tracking] = note.split(": ");
    return tracking.length ? `${courierLabel(courier)}: ${tracking.join(": ")}` : note;
  }
  return note;
}

/** Who did it: a staff member's email, or nobody (the customer at checkout, or the system). */
export function eventAuthor(event: OrderEvent) {
  return event.created_by ?? "Kupac ili sistem";
}

export type Address = {
  full_name: string;
  line1: string;
  line2?: string;
  city: string;
  postal_code: string;
  country?: string;
};

/** The API sends addresses as plain JSON objects (typed unknown): read one, or null if there's none. */
export function readAddress(value: unknown): Address | null {
  if (typeof value !== "object" || value === null) return null;
  const address = value as Partial<Address>;
  if (!address.full_name && !address.line1) return null;
  return {
    full_name: address.full_name ?? "",
    line1: address.line1 ?? "",
    line2: address.line2 ?? "",
    city: address.city ?? "",
    postal_code: address.postal_code ?? "",
    country: address.country ?? "",
  };
}

export function sameAddress(a: Address | null, b: Address | null) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** {"Zapremina": "50 ml"} -> "Zapremina: 50 ml" */
export function variantText(attributes: unknown) {
  if (typeof attributes !== "object" || attributes === null) return "";
  return Object.entries(attributes as Record<string, unknown>)
    .map(([name, value]) => `${name}: ${String(value)}`)
    .join(", ");
}
