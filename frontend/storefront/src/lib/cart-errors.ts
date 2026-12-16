/**
 * The API refuses a cart change with a `code` (see "Cart refusals carry a code" in
 * docs/decisions.md). Its `detail` is English, for developers; the customer reads this.
 */
export type CartRefusal = {
  code?: string;
  available?: number;
  max_quantity?: number;
};

export function cartErrorMessage(refusal: CartRefusal | undefined) {
  switch (refusal?.code) {
    case "unavailable":
      return "Ovaj proizvod trenutno nije u prodaji.";
    case "out_of_stock":
      return "Ovaj proizvod je upravo rasprodat.";
    case "not_enough_stock":
      return `Na stanju je samo ${refusal.available} kom. ovog proizvoda.`;
    case "over_limit":
      return `Možeš naručiti najviše ${refusal.max_quantity} kom. jednog proizvoda.`;
    case "cart_not_active":
      return "Korpa se upravo promenila. Pokušaj ponovo.";
    default:
      // No code: too many requests (429), the API unreachable, or a bug on our side.
      return "Dodavanje u korpu nije uspelo. Pokušaj ponovo.";
  }
}
