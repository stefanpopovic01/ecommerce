import Image from "next/image";

import { shop } from "@/config/shop";

import { Disclosure } from "./Disclosure";
import styles from "./HomeFaq.module.css";
import { Reveal } from "./Reveal";

/**
 * "Česta pitanja": a photo beside the questions. Each question is a native <details>, so it
 * opens and closes without JavaScript, works with the keyboard, and screen readers announce
 * it as expandable. Questions and answers are in shop.ts.
 */
export function HomeFaq() {
  const { title, image, imageAlt, imagePosition, items } = shop.faq;

  return (
    <Reveal>
      <section className={`page-width ${styles.section}`} aria-labelledby="home-faq">
        <div className={styles.photo}>
          <Image
            src={image}
            alt={imageAlt}
            fill
            sizes="(max-width: 48rem) 100vw, 34rem"
            style={{ objectPosition: imagePosition }}
          />
        </div>

        <div>
          <h2 id="home-faq" className={styles.title}>
            {title}
          </h2>

          <div className={styles.list}>
            {items.map((item) => (
              <Disclosure key={item.question} title={item.question}>
                <p>{item.answer}</p>
              </Disclosure>
            ))}
          </div>

          <p className={styles.more}>
            Ne vidite svoje pitanje? Pišite nam na <a href={`mailto:${shop.contact.email}`}>{shop.contact.email}</a>
          </p>
        </div>
      </section>
    </Reveal>
  );
}
