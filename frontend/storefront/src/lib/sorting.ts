/**
 * The ways a product listing can be sorted. `value` is what appears in the address
 * (?sort=cena-rastuce), `ordering` is what Django's product list understands.
 *
 * The visitor's ?sort is only ever looked up in this list, never passed on to Django
 * as it is: anything unknown just falls back to the first option.
 */
export const SORT_OPTIONS = [
  { value: "najnovije", label: "Najnovije", ordering: "-created_at" },
  { value: "cena-rastuce", label: "Cena: od najniže", ordering: "min_price" },
  { value: "cena-opadajuce", label: "Cena: od najviše", ordering: "-min_price" },
] as const;

export type SortOption = (typeof SORT_OPTIONS)[number];

export const DEFAULT_SORT = SORT_OPTIONS[0];

/** The option for ?sort=..., or the default when it's missing or unknown. */
export function findSort(value: string | string[] | undefined): SortOption {
  return SORT_OPTIONS.find((option) => option.value === value) ?? DEFAULT_SORT;
}
