import Image from "next/image";
import Link from "next/link";

import { categoryHref, getCategoryTree } from "@/lib/catalog";

import styles from "./HomeCategories.module.css";
import { Reveal } from "./Reveal";
import { SliderButtons } from "./SliderButtons";

// A shop with many categories would otherwise get a wall of tiles. The first six follow the
// sort_order set in the admin, so the shop decides which ones show.
const MAX_TILES = 6;

/**
 * One tile per top-level category (at most six), linking to its page. Uses the same category
 * tree as the header, so the home page makes no extra request for it.
 * If the API is down (empty tree), the section isn't shown.
 */
export async function HomeCategories() {
  const categories = await getCategoryTree();

  if (categories.length === 0) {
    return null;
  }

  return (
    <Reveal>
      <section className={`page-width ${styles.section}`} aria-labelledby="home-categories">
        <div className={styles.head}>
          <h2 id="home-categories" className={styles.title}>
            Kupujte po kategoriji
          </h2>
          <SliderButtons listId="home-categories-list" prevLabel="Prethodne kategorije" nextLabel="Sledeće kategorije" />
        </div>

        {/* A row that slides sideways: three tiles at a time on desktop, swiping on phones. */}
        <ul id="home-categories-list" className={styles.row}>
          {categories.slice(0, MAX_TILES).map((category) => (
            <li key={category.slug} data-reveal-item>
              <Link href={categoryHref(category.slug)} className={styles.tile}>
                {/* Without a picture the tile is plain blossom pink, so a new shop still works. */}
                <div className={`${styles.photo} glint glint-on-hover`}>
                  {category.image && (
                    // alt="": the link's text is the category name below, so the picture is decoration.
                    <Image src={category.image} alt="" fill sizes="(max-width: 48rem) 70vw, 26rem" />
                  )}
                </div>
                <span className={styles.name}>{category.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </Reveal>
  );
}
