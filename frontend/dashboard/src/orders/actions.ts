/**
 * The buttons on the order page that change an order: what each is called, who may use
 * it, and what its dialog asks and says. Which of them an order offers right now comes from
 * the API (`allowed_actions`); this file only describes them.
 */
import { ApiError } from "../lib/api/query";
import { formatMoney } from "../lib/format";

import type { OrderDetail } from "./details";

export type ActionName =
  "confirm" | "pack" | "ship" | "deliver" | "return" | "cancel" | "mark_paid" | "mark_refunded" | "fiscal_receipt";

/** The one text field a dialog may have, and the name the API expects for it. */
type TextField = {
  name: "note" | "reason" | "fiscal_receipt_number" | "tracking_number";
  label: string;
  hint?: string;
  required?: boolean;
  multiline?: boolean;
  maxLength: number;
};

export type OrderAction = {
  name: ActionName;
  /** The permission the API checks for it (see backend/orders/staff_views.py). */
  permission: string;
  button: (order: OrderDetail) => string;
  title: (order: OrderDetail) => string;
  /** What will happen, said before it happens. */
  description: (order: OrderDetail) => string;
  /** The dialog's confirm button: the same words as the page's button, or a fuller version. */
  confirm: (order: OrderDetail) => string;
  /** Shown on the page after it worked. */
  done: string;
  /** Moves the order forward: the page's main button. */
  primary?: boolean;
  /** Can't be undone: red buttons. */
  danger?: boolean;
  field?: TextField;
  /** The return dialog's "put the goods back in stock" checkbox. */
  restock?: boolean;
};

const MANAGE = "orders.manage_orders";
const FULFILL = "orders.fulfill_orders";
const PAYMENTS = "orders.manage_payments";

const isPickup = (order: OrderDetail) => !order.requires_address;
const awaitsCash = (order: OrderDetail) => order.payment_method === "cod" && order.payment_status === "unpaid";

export const ACTIONS: Record<ActionName, OrderAction> = {
  confirm: {
    name: "confirm",
    permission: MANAGE,
    button: () => "Potvrdi",
    title: () => "Potvrditi porudžbinu?",
    description: () => "Porudžbina prelazi u potvrđene i čeka pakovanje.",
    confirm: () => "Potvrdi",
    done: "Porudžbina je potvrđena.",
    primary: true,
  },
  pack: {
    name: "pack",
    permission: FULFILL,
    button: () => "Spakovano",
    title: () => "Označiti kao spakovano?",
    description: () => "Ako ste izdali fiskalni račun, upišite njegov broj. Možete ga dodati i kasnije.",
    confirm: () => "Spakovano",
    done: "Porudžbina je spakovana.",
    primary: true,
    field: { name: "fiscal_receipt_number", label: "Broj fiskalnog računa", maxLength: 64 },
  },
  ship: {
    name: "ship",
    permission: FULFILL,
    button: () => "Pošalji",
    title: () => "Predati kuriru?",
    description: (order) =>
      "Kupac dobija email sa brojem pošiljke." +
      (awaitsCash(order) ? ` Kurir naplaćuje ${formatMoney(order.grand_total)} pouzećem.` : ""),
    confirm: () => "Pošalji",
    done: "Porudžbina je poslata.",
    primary: true,
    // Required while every shipping method is the manual courier (staff copy the number
    // from the courier's site). A courier whose API makes the number would change this.
    field: { name: "tracking_number", label: "Broj pošiljke", hint: "Sa sajta kurira.", required: true, maxLength: 64 },
  },
  deliver: {
    name: "deliver",
    permission: FULFILL,
    // Pickup orders skip "shipped": packed, then collected in the shop.
    button: (order) => (isPickup(order) ? "Preuzeto" : "Isporučeno"),
    title: (order) => (isPickup(order) ? "Kupac je preuzeo porudžbinu?" : "Označiti kao isporučeno?"),
    description: (order) =>
      "Porudžbina prelazi u isporučene." +
      (awaitsCash(order) ? " Plaćanje označite posebno, kada novac od pouzeća stigne." : ""),
    confirm: (order) => (isPickup(order) ? "Preuzeto" : "Isporučeno"),
    done: "Porudžbina je isporučena.",
    primary: true,
  },
  return: {
    name: "return",
    permission: FULFILL,
    button: () => "Vraćeno",
    title: () => "Evidentirati povraćaj?",
    description: () => "Za pošiljku koju je kurir vratio ili koju je kupac vratio u roku za odustanak.",
    confirm: () => "Evidentiraj povraćaj",
    done: "Povraćaj je evidentiran.",
    danger: true,
    restock: true,
    field: { name: "note", label: "Napomena", hint: "Na primer razlog povraćaja.", multiline: true, maxLength: 1000 },
  },
  cancel: {
    name: "cancel",
    permission: MANAGE,
    button: () => "Otkaži",
    title: () => "Otkazati porudžbinu?",
    description: () =>
      "Proizvodi se vraćaju na stanje, a kupac dobija email da je porudžbina otkazana. Otkazivanje se ne može poništiti.",
    confirm: () => "Otkaži porudžbinu",
    done: "Porudžbina je otkazana.",
    danger: true,
    field: {
      name: "reason",
      label: "Razlog",
      hint: "Vide ga samo zaposleni, ne šalje se kupcu.",
      required: true,
      multiline: true,
      maxLength: 1000,
    },
  },
  mark_paid: {
    name: "mark_paid",
    permission: PAYMENTS,
    button: () => "Naplaćeno",
    title: () => "Označiti kao plaćeno?",
    description: (order) => `Novac od pouzeća (${formatMoney(order.grand_total)}) je stigao od kurira.`,
    confirm: () => "Naplaćeno",
    done: "Porudžbina je označena kao plaćena.",
  },
  mark_refunded: {
    name: "mark_refunded",
    permission: PAYMENTS,
    button: () => "Novac vraćen",
    title: () => "Označiti novac kao vraćen?",
    description: (order) => `Kupcu je vraćeno ${formatMoney(order.grand_total)}.`,
    confirm: () => "Novac vraćen",
    done: "Porudžbina je označena kao refundirana.",
  },
  fiscal_receipt: {
    name: "fiscal_receipt",
    permission: FULFILL,
    button: (order) => (order.fiscal_receipt_number ? "Izmeni račun" : "Upiši račun"),
    title: () => "Fiskalni račun",
    description: (order) =>
      order.fiscal_receipt_number
        ? "Ispravka ostaje zabeležena u istoriji, sa starim brojem."
        : "Broj sa fiskalnog računa izdatog za ovu porudžbinu.",
    confirm: () => "Sačuvaj",
    done: "Broj računa je sačuvan.",
    field: { name: "fiscal_receipt_number", label: "Broj fiskalnog računa", required: true, maxLength: 64 },
  },
};

/** The buttons this staff member sees for this order, in the API's order. */
export function visibleActions(order: OrderDetail, can: (permission: string) => boolean) {
  return order.allowed_actions
    .filter((name): name is ActionName => name in ACTIONS)
    .map((name) => ACTIONS[name])
    .filter((action) => can(action.permission));
}

/** Why an action failed, in words staff can act on. */
export function actionErrorMessage(error: Error) {
  if (!(error instanceof ApiError)) return "Server ne odgovara. Proverite vezu i pokušajte ponovo.";
  if (error.status === 409) return "Porudžbina je u međuvremenu promenjena. Prikazujemo njeno trenutno stanje.";
  if (error.status === 403) return "Nemate dozvolu za ovu radnju.";
  if (error.status === 404) return "Porudžbina više ne postoji.";
  switch (error.code) {
    case "reason_required":
      return "Upišite razlog otkazivanja.";
    case "receipt_required":
      return "Upišite broj fiskalnog računa.";
    case "courier_error":
      return "Pošiljka nije kreirana. Proverite broj pošiljke i pokušajte ponovo.";
    case "duplicate_tracking":
      return "Ovaj broj pošiljke već postoji na drugoj porudžbini.";
  }
  if (error.status === 400) return "Proverite unos i pokušajte ponovo.";
  return "Radnja nije uspela. Pokušajte ponovo za minut.";
}
