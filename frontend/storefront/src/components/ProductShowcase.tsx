"use client";

import Image from "next/image";
import { type ReactNode, useState } from "react";

import { type Product, readAttributes, type Variant } from "@/lib/catalog";
import { formatPrice } from "@/lib/format";

import { useCart } from "./CartProvider";
import styles from "./ProductShowcase.module.css";

type Props = {
  product: Product;
  intro: ReactNode; // above the price: the trail and the name (rendered on the server)
  children: ReactNode; // below the sizes: description and details (rendered on the server)
};

/**
 * The top of a product page: the photos on the left, name, price and sizes on the right.
 * One client component for both, because choosing a size changes the price, the stock
 * line and, when the shop gave that size its own photo, the photo. Every size's price and
 * stock came with the page, so choosing one is instant and asks the server nothing.
 */
export function ProductShowcase({ product, intro, children }: Props) {
  const { images, variants } = product;

  // The first size that can be bought, else the first one (all sold out).
  const [variant, setVariant] = useState<Variant | undefined>(
    () => variants.find((option) => option.in_stock) ?? variants[0],
  );
  const [photoIndex, setPhotoIndex] = useState(0);
  const { add, openDrawer } = useCart();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addToCart() {
    if (!variant || adding) return;
    setAdding(true);
    setError(null);
    const refusal = await add(variant.id);
    setAdding(false);
    // Added: the drawer shows it in the cart. Refused: say why, under the button.
    if (refusal) {
      setError(refusal);
    } else {
      openDrawer();
    }
  }

  function chooseVariant(next: Variant) {
    setVariant(next);
    setError(null); // a message about the other size would now be misleading
    // A photo the shop attached to this size (variant_id), if there is one.
    const ownPhoto = images.findIndex((image) => image.variant_id === next.id);
    if (ownPhoto !== -1) setPhotoIndex(ownPhoto);
  }

  const photo = images[photoIndex];
  // What the sizes are called ("Zapremina"), from the first size's attribute names.
  const optionName = readAttributes(variants[0]?.attributes)
    .map(([name]) => name)
    .join(", ");

  return (
    <div className={styles.showcase}>
      <div className={styles.gallery}>
        <div className={styles.photo}>
          {photo?.public_id && (
            <Image
              // key: a new photo is a new element, so it fades in (see .photo img).
              key={photo.public_id}
              src={photo.public_id}
              alt={photo.alt_text || product.name}
              fill
              sizes="(max-width: 48rem) 100vw, 45vw"
              // The first photo is the largest thing on screen: fetch it before anything else.
              preload={photoIndex === 0}
              fetchPriority={photoIndex === 0 ? "high" : undefined}
            />
          )}
        </div>

        {images.length > 1 && (
          <ul className={styles.thumbs}>
            {images.map((image, index) =>
              image.public_id ? (
                <li key={image.id}>
                  <button
                    type="button"
                    className={styles.thumb}
                    aria-label={`Fotografija ${index + 1} od ${images.length}`}
                    aria-pressed={index === photoIndex}
                    onClick={() => setPhotoIndex(index)}
                  >
                    <Image src={image.public_id} alt="" fill sizes="5rem" />
                  </button>
                </li>
              ) : null,
            )}
          </ul>
        )}
      </div>

      <div className={styles.info}>
        {intro}

        {/* aria-live: a screen reader reads the new price when another size is chosen. */}
        <div className={styles.price} aria-live="polite">
          {variant ? (
            // key: a new price fades in, so the change is noticed.
            <p key={variant.id} className={styles.amount}>
              <span className={variant.compare_at_price ? styles.salePrice : undefined}>
                {formatPrice(variant.price)}
              </span>
              {variant.compare_at_price && (
                <s className={styles.oldPrice}>
                  <span className="visually-hidden">Stara cena: </span>
                  {formatPrice(variant.compare_at_price)}
                </s>
              )}
            </p>
          ) : (
            <p className={styles.unavailable}>Trenutno nije u prodaji.</p>
          )}
        </div>

        {/* Real radio buttons, drawn as pills: arrow keys move between sizes, a screen
            reader says which is chosen, and the cart can read the choice from a form. */}
        {variants.length > 1 && (
          <fieldset className={styles.options}>
            <legend className={styles.legend}>{optionName || "Izaberite"}</legend>
            {variants.map((option) => (
              <label key={option.id} className={styles.option}>
                <input
                  type="radio"
                  name="variant"
                  value={option.id}
                  checked={option.id === variant?.id}
                  disabled={!option.in_stock}
                  onChange={() => chooseVariant(option)}
                  className="visually-hidden"
                />
                {readAttributes(option.attributes)
                  .map(([, value]) => value)
                  .join(", ") || option.sku}
                {!option.in_stock && <span className="visually-hidden"> (rasprodato)</span>}
              </label>
            ))}
          </fieldset>
        )}

        {variant && (
          <p className={styles.stock}>
            {!variant.in_stock ? "Rasprodato" : variant.low_stock ? "Još samo nekoliko komada" : "Na stanju"}
          </p>
        )}

        {variant && (
          <>
            {/* While the request runs, addToCart ignores clicks, so a double click adds one,
                not two. Not `disabled`: a disabled button loses keyboard focus, and the drawer
                would have nowhere to return it when it closes. */}
            <button
              type="button"
              className={styles.add}
              disabled={!variant.in_stock}
              aria-disabled={adding}
              onClick={addToCart}
            >
              {adding ? "Dodajem…" : "Dodaj u korpu"}
            </button>
            {/* role="status": a screen reader reads the refusal without moving focus. */}
            <p role="status" className={styles.addError}>
              {error}
            </p>
          </>
        )}

        {children}
      </div>
    </div>
  );
}
