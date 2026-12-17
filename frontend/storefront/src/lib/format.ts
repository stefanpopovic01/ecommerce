/**
 * Prices come from the API as decimal strings ("1990.00"), because floating-point
 * numbers can't hold money exactly. Turning one into a number is fine for showing it;
 * totals are always calculated by the backend, never added up here.
 */
// Decimals stated, not left to the engine: browsers' currency data says the dinar has
// none (Chromium shows 523,33 as "523 RSD"), while Node's says two. Without this, the
// same amount would read differently on the server and in the browser.
const rsd = new Intl.NumberFormat("sr-RS", {
  style: "currency",
  currency: "RSD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const rsdWhole = new Intl.NumberFormat("sr-RS", { style: "currency", currency: "RSD", maximumFractionDigits: 0 });

const plural = new Intl.PluralRules("sr");

/** "1 proizvod", "2 proizvoda", "5 proizvoda", "21 proizvod": Serbian plural forms. */
export function formatProductCount(count: number): string {
  return `${count} ${plural.select(count) === "one" ? "proizvod" : "proizvoda"}`;
}

/** "2.690 RSD" for whole amounts, "2.690,50 RSD" when there are para. */
export function formatPrice(amount: string): string {
  const value = Number(amount);
  return (Number.isInteger(value) ? rsdWhole : rsd).format(value);
}

/** "2–3 radna dana", "1 radni dan", "5 radnih dana": a delivery estimate in working days. */
export function formatWorkingDays(min: number, max: number): string {
  const days = min === max ? `${max}` : `${min}–${max}`;
  const form = plural.select(max);
  return `${days} ${form === "one" ? "radni dan" : form === "few" ? "radna dana" : "radnih dana"}`;
}
