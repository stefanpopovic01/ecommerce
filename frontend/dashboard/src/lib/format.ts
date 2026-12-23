// Numbers and dates the Serbian way, in Latin script ("sr-RS" alone gives Cyrillic month
// names). Amounts come from the API as decimal strings ("4590.00") and are only formatted
// here, never calculated with.

// Decimals stated, not left to the engine: Chromium's currency data says the dinar has
// none ("3.040 RSD"), Node's says two. Always two in the panel, so amounts line up.
const money = new Intl.NumberFormat("sr-Latn-RS", {
  style: "currency",
  currency: "RSD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const dateTime = new Intl.DateTimeFormat("sr-Latn-RS", { dateStyle: "medium", timeStyle: "short" });

/** "4590.00" -> "4.590,00 RSD" */
export function formatMoney(amount: string) {
  return money.format(Number(amount));
}

/** An API timestamp -> "23. 12. 2026. 14:05", in the browser's time zone (the shop's, for staff in Serbia). */
export function formatDateTime(iso: string) {
  return dateTime.format(new Date(iso));
}
