/**
 * Prices come from the API as decimal strings ("1990.00"), because floating-point
 * numbers can't hold money exactly. Turning one into a number is fine for showing it;
 * totals are always calculated by the backend, never added up here.
 */
const rsd = new Intl.NumberFormat("sr-RS", { style: "currency", currency: "RSD" });

export function formatPrice(amount: string): string {
  return rsd.format(Number(amount));
}
