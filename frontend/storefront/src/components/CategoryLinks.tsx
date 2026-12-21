import Link from "next/link";

import styles from "./CategoryLinks.module.css";

type Props = {
  label: string; // what the row is, for screen readers ("Potkategorije", "Kategorije")
  links: { name: string; href: string }[];
  currentHref?: string; // the page being shown, highlighted (none on the 404 page)
};

/**
 * A row of pill links under a listing's heading. On a category page: "Sve" (the whole
 * category) and its subcategories; on a subcategory's page, its siblings, so the visitor
 * can switch without going back. On /proizvodi: "Sve" and the top-level categories.
 * Scrolls sideways when there are many.
 */
export function CategoryLinks({ label, links, currentHref }: Props) {
  return (
    <nav aria-label={label}>
      <ul className={styles.links}>
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className={styles.link}
              aria-current={link.href === currentHref ? "page" : undefined}
            >
              {link.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
