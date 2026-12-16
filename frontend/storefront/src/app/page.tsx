import { HomeHero } from "@/components/HomeHero";
import { api } from "@/lib/api/server";
import { formatPrice } from "@/lib/format";

import styles from "./page.module.css";

// The page is built once and cached; a request after 60 seconds gets the cached page and
// triggers a rebuild in the background, so a changed price shows within about a minute.
// If Django is down during a rebuild, the last good page keeps being served.
export const revalidate = 60;

// A server component (the default in the app/ folder): it runs on the server, can await
// data, and sends finished HTML. The product names are in the page source, which is what
// search engines and link previews read.
export default async function HomePage() {
  const { data, response } = await api.GET("/api/products/");
  if (!data) {
    throw new Error(`GET /api/products/ failed with ${response.status}`);
  }

  return (
    <main>
      <HomeHero />

      {/* Placeholder until the product sections are designed. */}
      <section className={styles.products} aria-labelledby="proizvodi">
        <h2 id="proizvodi">Proizvodi</h2>
        <ul className={styles.list}>
          {data.results.map((product) => (
            <li key={product.id}>
              {product.name} <span className={styles.price}>{formatPrice(product.min_price)}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
