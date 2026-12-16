import Image from "next/image";
import Link from "next/link";

import type { components } from "@/lib/api/schema";
import { productHref } from "@/lib/catalog";
import { formatPrice } from "@/lib/format";

import styles from "./ProductCard.module.css";

type Product = components["schemas"]["ProductList"];

/**
 * One product in a list: photo, name, price. The whole card is one link to the product
 * page. Used on the home page now, and later on category and search pages.
 */
export function ProductCard({ product }: { product: Product }) {
  // The price before the sale, or null when the product isn't on sale.
  const oldPrice = product.compare_at_price;
  const onSale = oldPrice !== null;
  // Products with sizes (30 ml / 50 ml) cost different amounts: show the lowest, with "od".
  const hasPriceRange = product.min_price !== product.max_price;
  const photo = product.image?.public_id;

  return (
    <Link href={productHref(product.slug)} className={styles.card}>
      <div className={`${styles.photo} glint glint-on-hover`}>
        {photo && (
          <Image
            src={photo}
            // The product's name is right below as text, so an empty alt is fine when the
            // shop didn't describe the photo: a screen reader won't read the name twice.
            alt={product.image?.alt_text ?? ""}
            fill
            // How wide the photo is on screen, so the browser downloads the right size:
            // most of the screen on phones (70%, as in CollectionRow), a quarter of the page on desktop.
            sizes="(max-width: 48rem) 70vw, 20rem"
          />
        )}

        {!product.in_stock && <span className={styles.badge}>Rasprodato</span>}
        {product.in_stock && onSale && <span className={styles.badge}>Akcija</span>}
      </div>

      <p className={styles.category}>{product.category.name}</p>
      <h3 className={styles.name}>{product.name}</h3>

      <p className={styles.price}>
        <span className={onSale ? styles.salePrice : undefined}>
          {hasPriceRange && "od "}
          {formatPrice(product.min_price)}
        </span>
        {oldPrice && (
          <s className={styles.oldPrice}>
            <span className="visually-hidden">Stara cena: </span>
            {formatPrice(oldPrice)}
          </s>
        )}
      </p>
    </Link>
  );
}
