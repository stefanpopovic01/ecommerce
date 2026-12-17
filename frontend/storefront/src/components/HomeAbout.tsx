import Image from "next/image";

import { shop } from "@/config/shop";

import styles from "./HomeAbout.module.css";
import { Reveal } from "./Reveal";

/**
 * "O nama": a full-width photo, and the shop's short story on a white card that rises over
 * its lower edge.
 * Photo and text are in shop.ts. The text is on a card rather than straight on the photo
 * (like the hero), so it stays easy to read whatever photo a shop picks.
 */
export function HomeAbout() {
  const { image, imageAlt, imagePosition, title, text } = shop.about;

  return (
    <Reveal>
      <section className={styles.section} aria-labelledby="home-about">
        <div className={styles.photo}>
          <Image src={image} alt={imageAlt} fill sizes="100vw" style={{ objectPosition: imagePosition }} />
        </div>

        <div className={`page-width ${styles.inner}`}>
          <div className={styles.card}>
            <h2 id="home-about" className={styles.title}>
              {title}
            </h2>
            <div className={styles.text}>
              {text.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              <p className={styles.contact}>
                Pišite nam na <a href={`mailto:${shop.contact.email}`}>{shop.contact.email}</a>
              </p>
            </div>
          </div>
        </div>
      </section>
    </Reveal>
  );
}
