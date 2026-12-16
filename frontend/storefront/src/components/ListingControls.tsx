"use client";

import { useRouter } from "next/navigation";

import type { Filters } from "@/lib/filters";
import type { SortOption } from "@/lib/sorting";
import { withQuery } from "@/lib/url";

import styles from "./ListingControls.module.css";

type Props = {
  action: string; // the listing's address, e.g. "/kategorija/nega-lica"
  sortOptions: readonly SortOption[]; // this listing's sorts; the first is its default
  sort: string; // the sort being shown, e.g. "cena-rastuce"
  filters: Filters; // the filters being shown
};

/**
 * The filters and the sort above a product listing, in one form so that changing one
 * keeps the others. The page itself reads them from the address (?na-stanju=1&sort=...),
 * so all this does is go to the right address:
 * - ticking a box or picking a sort goes there at once;
 * - the price boxes go there with "Primeni" (or Enter), not on every keystroke.
 *
 * Without JavaScript it's still a plain GET form that works, just with a button press.
 */
export function ListingControls({ action, sortOptions, sort, filters }: Props) {
  const router = useRouter();

  function submit(form: HTMLFormElement) {
    // Only what's filled in, so the address stays short: no "?od=&do=", no default sort.
    // No "page" either, so the new results start on page 1.
    const params: Record<string, string> = {};
    for (const [name, value] of new FormData(form)) {
      if (typeof value !== "string" || value === "") continue;
      if (name === "sort" && value === sortOptions[0].value) continue;
      params[name] = value;
    }
    router.push(withQuery(action, params), { scroll: false });
  }

  return (
    <form
      action={action}
      className={styles.controls}
      onSubmit={(event) => {
        event.preventDefault();
        submit(event.currentTarget);
      }}
      onChange={(event) => {
        // React's onChange fires on every keystroke too; only boxes and the sort go at once.
        const field = event.target;
        const isCheckbox = field instanceof HTMLInputElement && field.type === "checkbox";
        if (isCheckbox || field instanceof HTMLSelectElement) submit(event.currentTarget);
      }}
    >
      <div className={styles.filters}>
        <label className={styles.toggle}>
          <input type="checkbox" name="na-stanju" value="1" defaultChecked={filters.inStock} />
          Na stanju
        </label>
        <label className={styles.toggle}>
          <input type="checkbox" name="na-akciji" value="1" defaultChecked={filters.onSale} />
          Na akciji
        </label>

        <div className={styles.price} role="group" aria-label="Cena u dinarima">
          <input
            type="number"
            name="od"
            min="0"
            inputMode="numeric"
            placeholder="Cena od"
            aria-label="Cena od"
            defaultValue={filters.minPrice ?? ""}
            className={styles.priceInput}
          />
          <span aria-hidden="true">–</span>
          <input
            type="number"
            name="do"
            min="0"
            inputMode="numeric"
            placeholder="do"
            aria-label="Cena do"
            defaultValue={filters.maxPrice ?? ""}
            className={styles.priceInput}
          />
          <button type="submit" className={styles.apply}>
            Primeni
          </button>
        </div>
      </div>

      <label className={styles.sort}>
        Sortiraj
        <select name="sort" defaultValue={sort} className={styles.select}>
          {sortOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </form>
  );
}
