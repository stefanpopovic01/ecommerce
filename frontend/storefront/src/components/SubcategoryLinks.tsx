import Link from "next/link";

import { categoryHref, type CategoryNode } from "@/lib/catalog";

import styles from "./SubcategoryLinks.module.css";

type Props = {
  group: CategoryNode; // the category whose subcategories are listed
  currentSlug: string; // the page being shown, highlighted
};

/**
 * A row of links under a category's heading: "Sve" (the whole category), then each
 * subcategory. On a subcategory's page the same row shows its siblings, so the visitor
 * can switch without going back. Scrolls sideways when there are many.
 */
export function SubcategoryLinks({ group, currentSlug }: Props) {
  const links = [{ name: "Sve", slug: group.slug }, ...group.children];

  return (
    <nav aria-label="Potkategorije">
      <ul className={styles.links}>
        {links.map((link) => (
          <li key={link.slug}>
            <Link
              href={categoryHref(link.slug)}
              className={styles.link}
              aria-current={link.slug === currentSlug ? "page" : undefined}
            >
              {link.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
