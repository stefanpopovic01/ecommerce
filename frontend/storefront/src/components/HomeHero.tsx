import Link from "next/link";

import { shop } from "@/config/shop";
import { cloudinaryVideo, cloudinaryVideoFrame } from "@/lib/cloudinary";

import styles from "./HomeHero.module.css";
import { HeroVideo } from "./HeroVideo";

/**
 * The home page's first screen: a slow video filling the screen, with the headline and two
 * buttons centred on top. It sits under the transparent header (see SiteHeader); the
 * data-under-header attribute is what tells the header to start transparent.
 *
 * The text is server-rendered HTML, so it shows at once and search engines read it; only
 * the video's play/pause is a client component.
 */
export function HomeHero() {
  const { hero } = shop;

  return (
    <section className={styles.hero} data-under-header aria-labelledby="hero-title">
      <HeroVideo
        // Desktop: the full 16:9 clip. Phones: Cloudinary crops it to a tall 9:16 at a
        // lower width, so phones download about a third as much.
        desktopSrc={cloudinaryVideo(hero.video, "w_1920")}
        mobileSrc={cloudinaryVideo(hero.video, "c_fill,ar_9:16,w_720")}
        poster={cloudinaryVideoFrame(hero.video, "w_1920")}
        mobilePoster={cloudinaryVideoFrame(hero.video, "c_fill,ar_9:16,w_720")}
      />

      <div className={styles.content}>
        <h1 id="hero-title" className={styles.title}>
          {hero.title}
        </h1>
        <p className={styles.text}>{hero.text}</p>
        <div className={styles.actions}>
          <Link href={hero.primary.href} className={`${styles.button} ${styles.primary}`}>
            {hero.primary.label}
          </Link>
          <Link href={hero.secondary.href} className={`${styles.button} ${styles.secondary}`}>
            {hero.secondary.label}
          </Link>
        </div>
      </div>
    </section>
  );
}
