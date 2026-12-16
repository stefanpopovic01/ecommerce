import Link from "next/link";

import { shop } from "@/config/shop";
import { ALL_PRODUCTS_HREF, categoryHref, getCategoryTree } from "@/lib/catalog";

import { FooterWordmark } from "./FooterWordmark";
import { Logo } from "./Logo";
import styles from "./SiteFooter.module.css";

// Pages every Serbian webshop needs; they get written in the SEO and legal pages step.
const HELP_LINKS = [
  { href: "/dostava-i-placanje", label: "Dostava i plaćanje" },
  { href: "/povracaj-i-reklamacije", label: "Povraćaj i reklamacije" },
  { href: "/uslovi-kupovine", label: "Uslovi kupovine" },
  { href: "/privatnost", label: "Privatnost" },
];

/**
 * The bottom of every page, on plum: the logo and a line about the shop, links, contact,
 * the giant rose name, and what the law asks
 * a webshop to show: the seller's company name, city, PIB and registration number.
 */
export async function SiteFooter() {
  const categories = await getCategoryTree();

  return (
    <footer className={styles.footer}>
      <div className={`page-width ${styles.columns}`}>
        <div className={styles.about}>
          <Link href="/" className={styles.home} aria-label={`${shop.name}, početna strana`}>
            <Logo />
          </Link>
          <p className={styles.tagline}>{shop.tagline}</p>
        </div>

        {categories.length > 0 && (
          <nav aria-labelledby="footer-kupovina">
            <h2 id="footer-kupovina" className={styles.heading}>
              Kupovina
            </h2>
            <ul className={styles.list}>
              <li>
                <Link href={ALL_PRODUCTS_HREF}>Svi proizvodi</Link>
              </li>
              {categories.map((category) => (
                <li key={category.slug}>
                  <Link href={categoryHref(category.slug)}>{category.name}</Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <nav aria-labelledby="footer-pomoc">
          <h2 id="footer-pomoc" className={styles.heading}>
            Pomoć
          </h2>
          <ul className={styles.list}>
            {HELP_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href}>{link.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <h2 className={styles.heading}>Kontakt</h2>
          <ul className={styles.list}>
            <li>
              <a href={`mailto:${shop.contact.email}`}>{shop.contact.email}</a>
            </li>
            <li>{shop.company.city}, Srbija</li>
          </ul>
        </div>
      </div>

      <div className={`page-width ${styles.wordmarkRow}`}>
        <FooterWordmark />
      </div>

      <div className="page-width">
        <div className={styles.legal}>
          <p>
            {shop.company.legalName}, {shop.company.city}. PIB {shop.company.pib}, matični broj{" "}
            {shop.company.registrationNumber}
          </p>
          <p>
            © {new Date().getFullYear()} {shop.name}
          </p>
        </div>
      </div>
    </footer>
  );
}
