/**
 * The ways a product listing can be sorted. `value` is what appears in the address
 * (?sort=cena-rastuce), `ordering` is what Django's product list understands.
 *
 * Each kind of listing has its own list; the first option is its default, which the
 * address leaves out. The visitor's ?sort is only ever looked up in the list, never
 * passed on to Django as it is: anything unknown just falls back to the default.
 */
export type SortOption = {
  value: string;
  label: string;
  ordering?: string; // none: Django's own order for that listing
};

const NEWEST: SortOption = { value: "najnovije", label: "Najnovije", ordering: "-created_at" };
const PRICE_UP: SortOption = { value: "cena-rastuce", label: "Cena: od najniže", ordering: "min_price" };
const PRICE_DOWN: SortOption = { value: "cena-opadajuce", label: "Cena: od najviše", ordering: "-min_price" };

/** Categories: newest first. */
export const CATEGORY_SORTS: readonly SortOption[] = [NEWEST, PRICE_UP, PRICE_DOWN];

/**
 * Collections: first the order the shop chose in the admin. It sends no ordering, and
 * Django then keeps the collection's own order.
 */
export const COLLECTION_SORTS: readonly SortOption[] = [
  { value: "preporuceno", label: "Preporučeno" },
  NEWEST,
  PRICE_UP,
  PRICE_DOWN,
];

/** The option for ?sort=... in this list, or the list's default when it's missing or unknown. */
export function findSort(options: readonly SortOption[], value: string | string[] | undefined): SortOption {
  return options.find((option) => option.value === value) ?? options[0];
}

/** The sort as it goes into the address: nothing for the default, so links stay short. */
export function sortForUrl(options: readonly SortOption[], sort: SortOption): Record<string, string> {
  return sort === options[0] ? {} : { sort: sort.value };
}
