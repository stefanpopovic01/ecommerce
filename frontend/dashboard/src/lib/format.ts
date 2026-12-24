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

const compact = new Intl.NumberFormat("sr-Latn-RS", { notation: "compact" });
const shortDay = new Intl.DateTimeFormat("sr-Latn-RS", { day: "numeric", month: "short" });
const longDay = new Intl.DateTimeFormat("sr-Latn-RS", { weekday: "long", day: "numeric", month: "long" });
const plural = new Intl.PluralRules("sr-Latn-RS");

/** 25000 -> "25 hilj.": axis labels, where the full amount doesn't fit. */
export function formatCompact(amount: number) {
  return compact.format(amount);
}

/**
 * An API date ("2026-12-18", no time) -> a Date at local midnight. new Date("2026-12-18")
 * would read it as UTC midnight, which is still the 17th anywhere west of Greenwich.
 */
function localDate(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** "2026-12-18" -> "18. dec" */
export function formatShortDay(isoDate: string) {
  return shortDay.format(localDate(isoDate));
}

/** "2026-12-18" or a Date -> "petak, 18. decembar" */
export function formatLongDay(day: string | Date) {
  return longDay.format(typeof day === "string" ? localDate(day) : day);
}

/** 1 -> "1 porudžbina", 3 -> "3 porudžbine", 5 -> "5 porudžbina", 21 -> "21 porudžbina" */
export function formatOrderCount(count: number) {
  return `${count} ${plural.select(count) === "few" ? "porudžbine" : "porudžbina"}`;
}

/** 1 -> "1 proizvod", 3 -> "3 proizvoda", 5 -> "5 proizvoda", 21 -> "21 proizvod" */
export function formatProductCount(count: number) {
  return `${count} ${plural.select(count) === "one" ? "proizvod" : "proizvoda"}`;
}
