/**
 * Prices come from the API as decimal strings ("1990.00"), because floating-point
 * numbers can't hold money exactly. Turning one into a number is fine for showing it;
 * totals are always calculated by the backend, never added up here.
 */
const rsd = new Intl.NumberFormat("sr-RS", { style: "currency", currency: "RSD" });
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
