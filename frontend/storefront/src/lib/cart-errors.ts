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
      return `Možete naručiti najviše ${refusal.max_quantity} kom. jednog proizvoda.`;
    case "cart_not_active":
      return "Korpa se upravo promenila. Pokušajte ponovo.";
    default:
      // No code: too many requests (429), the line already gone (404), the API unreachable.
      return "Promena korpe nije uspela. Pokušajte ponovo.";
  }
}

/** What's wrong with a line already in the cart (its `issue`): stock and availability change. */
export function lineIssueMessage(issue: string | null, available: number) {
  switch (issue) {
    case "unavailable":
      return "Više nije u prodaji.";
    case "out_of_stock":
      return "Rasprodato.";
    case "not_enough_stock":
      return `Na stanju je samo ${available} kom.`;
    case "over_limit":
      return "Više komada nego što je dozvoljeno po porudžbini.";
    default:
      return null;
  }
}
