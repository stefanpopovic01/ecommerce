import Link from "next/link";

import { shop } from "@/config/shop";
import { categoryHref, getCategoryTree } from "@/lib/catalog";

import { CartLink } from "./CartLink";
import { HeaderShell } from "./HeaderShell";
import { Logo } from "./Logo";
import { MobileMenu } from "./MobileMenu";
import styles from "./SiteHeader.module.css";

/**
 * The bar on top of every page. A server component: the category links are in the HTML
 * the server sends, so they work before any JavaScript loads and search engines follow them.
 * Only the mobile menu's open/close needs JavaScript, so only that part is a client component.
 */
export async function SiteHeader() {
  const categories = await getCategoryTree();

  return (
    <HeaderShell>
      <div className={`page-width ${styles.bar}`}>
        <Link href="/" className={styles.home} aria-label={`${shop.name}, početna strana`}>
          <Logo />
        </Link>

        {categories.length > 0 && (
          <nav aria-label="Kategorije" className={styles.nav}>
            <ul className={styles.navList}>
              {categories.map((category) => (
                <li key={category.slug}>
                  <Link href={categoryHref(category.slug)} className={styles.link}>
                    {category.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <ul className={styles.actions}>
          <li className={styles.wideOnly}>
            <Link href="/pretraga" className={styles.link}>
              Pretraga
            </Link>
          </li>
          <li className={styles.wideOnly}>
            <Link href="/nalog" className={styles.link}>
              Nalog
            </Link>
          </li>
          <li className={styles.narrowOnly}>
            <MobileMenu categories={categories} />
          </li>
          <li>
            <CartLink />
          </li>
        </ul>
      </div>
    </HeaderShell>
  );
}
