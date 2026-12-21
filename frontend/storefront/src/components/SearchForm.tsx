import { SEARCH_HREF } from "@/lib/catalog";

import styles from "./SearchForm.module.css";

/**
 * The search field. A plain GET form to /pretraga, so a search is just an address and works
 * without JavaScript. role="search" tells screen readers what this form is for.
 */
export function SearchForm({ query = "" }: { query?: string }) {
  return (
    <form action={SEARCH_HREF} method="get" role="search" className={styles.form}>
      <label htmlFor="search-q" className="visually-hidden">
        Pretražite proizvode
      </label>
      <input
        id="search-q"
        type="search"
        name="q"
        defaultValue={query}
        placeholder="Serum, krema, sastojak…"
        maxLength={100}
        required
        className={styles.input}
        // enterKeyHint: the phone keyboard's Enter key says "search".
        enterKeyHint="search"
      />
      <button type="submit" className={styles.button}>
        Traži
      </button>
    </form>
  );
}
