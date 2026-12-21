import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { findLegalPage, legalHref, legalPages, SHIPPING_METHODS } from "@/config/legal";
import { shop } from "@/config/shop";
import { api } from "@/lib/api/server";
import { formatDate, formatPrice, formatWorkingDays } from "@/lib/format";

import styles from "./page.module.css";

// Only the pages in config/legal.ts exist: any other address at this level is a 404.
export const dynamicParams = false;
// Built once and refreshed at most every minute, for the shipping prices on one of them.
export const revalidate = 60;

export function generateStaticParams() {
  return legalPages.map((page) => ({ legal: page.slug }));
}

export async function generateMetadata({ params }: PageProps<"/[legal]">): Promise<Metadata> {
  const page = findLegalPage((await params).legal);
  if (!page) return {};
  return { title: page.title, description: page.description, alternates: { canonical: legalHref(page.slug) } };
}

/**
 * The shop's legal and help pages (Uslovi kupovine, Privatnost, ...), from config/legal.ts.
 * Beside the text: the other such pages, and this page's sections to jump to, because
 * people come to these pages looking for one answer, not to read them through.
 */
export default async function LegalPage({ params }: PageProps<"/[legal]">) {
  const page = findLegalPage((await params).legal);
  if (!page) notFound();

  const usesShipping = page.sections.some((section) => section.body.includes(SHIPPING_METHODS));
  const methods = usesShipping ? await shippingMethods() : [];

  return (
    <main className={`page-width ${styles.page}`}>
      <aside className={styles.aside}>
        <nav aria-label="Informacije za kupce">
          <ul className={styles.pages}>
            {legalPages.map((other) => (
              <li key={other.slug}>
                <Link
                  href={legalHref(other.slug)}
                  aria-current={other.slug === page.slug ? "page" : undefined}
                  className={styles.pageLink}
                >
                  {other.title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <article className={styles.article}>
        <header className={styles.head}>
          <h1 className={styles.title}>{page.title}</h1>
          <p className={styles.updated}>Poslednja izmena: {formatDate(page.updated)}</p>
        </header>

        <nav aria-label="Na ovoj stranici" className={styles.contents}>
          <ol>
            {page.sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.heading}</a>
              </li>
            ))}
          </ol>
        </nav>

        {page.sections.map((section) => (
          <section key={section.id} id={section.id} className={styles.section}>
            <h2 className={styles.heading}>{section.heading}</h2>
            {section.body.map((block, index) =>
              block === SHIPPING_METHODS ? (
                <ShippingTable key={index} methods={methods} />
              ) : typeof block === "object" && "form" in block ? (
                <div key={index} className={styles.form}>
                  {block.form.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              ) : Array.isArray(block) ? (
                <ul key={index} className={styles.list}>
                  {block.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p key={index}>{block}</p>
              ),
            )}
          </section>
        ))}

        <p className={styles.contact}>
          Imate pitanje? Pišite nam na <a href={`mailto:${shop.contact.email}`}>{shop.contact.email}</a>.
        </p>
      </article>
    </main>
  );
}

type ShippingMethod = Awaited<ReturnType<typeof shippingMethods>>[number];

async function shippingMethods() {
  const { data, response } = await api.GET("/api/shipping-methods/");
  if (!data) throw new Error(`GET /api/shipping-methods/ failed with ${response.status}`);
  return data;
}

/** The shop's shipping methods as the backend has them now, so the page never shows an old price. */
function ShippingTable({ methods }: { methods: ShippingMethod[] }) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">Način</th>
          <th scope="col">Cena</th>
          <th scope="col">Rok</th>
        </tr>
      </thead>
      <tbody>
        {methods.map((method) => (
          <tr key={method.id}>
            <th scope="row">
              {method.name}
              {method.description && <span className={styles.note}>{method.description}</span>}
            </th>
            <td>
              {Number(method.price) === 0 ? "Besplatno" : formatPrice(method.price)}
              {method.free_over != null && (
                <span className={styles.note}>besplatno od {formatPrice(method.free_over)}</span>
              )}
            </td>
            <td>
              {method.estimated_days_min != null && method.estimated_days_max != null
                ? formatWorkingDays(method.estimated_days_min, method.estimated_days_max)
                : "Javljamo kada je spremna" /* pickup: no delivery days */}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
