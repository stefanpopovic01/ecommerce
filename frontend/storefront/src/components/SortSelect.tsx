"use client";

import { SORT_OPTIONS } from "@/lib/sorting";

import styles from "./SortSelect.module.css";

type Props = {
  value: string; // the sort being shown, e.g. "cena-rastuce"
};

/**
 * The "Sortiraj" dropdown. It sits inside a GET form, so picking an option submits the
 * form and the page reloads its products as /kategorija/...?sort=cena-rastuce.
 * This is the only part that needs JavaScript: submitting as soon as the choice changes.
 */
export function SortSelect({ value }: Props) {
  return (
    <label className={styles.sort}>
      Sortiraj
      <select
        name="sort"
        defaultValue={value}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        className={styles.select}
      >
        {SORT_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
