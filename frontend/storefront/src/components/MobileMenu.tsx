"use client";

import Link from "next/link";
import { useRef } from "react";

import { categoryHref, type CategoryNode, SEARCH_HREF } from "@/lib/catalog";

import { AccountLink } from "./AccountLink";
import styles from "./MobileMenu.module.css";

/**
 * The menu on small screens: a full-height panel built on the browser's own <dialog>.
 * showModal() gives us, for free, what's easy to get wrong by hand: focus moves into the
 * panel and stays there, Escape closes it, the page behind can't be clicked or reached
 * with Tab, and screen readers treat it as a dialog. On close, focus returns to the button.
 */
export function MobileMenu({ categories }: { categories: CategoryNode[] }) {
  const dialog = useRef<HTMLDialogElement>(null);

  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" className={styles.open} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        Meni
      </button>

      <dialog
        ref={dialog}
        className={styles.panel}
        aria-label="Meni"
        // Following a link inside changes the page but not the dialog, so close it ourselves.
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) close();
        }}
      >
        <div className={styles.top}>
          <button type="button" className={styles.close} onClick={close}>
            Zatvori
          </button>
        </div>

        <nav aria-label="Kategorije">
          <ul className={styles.categories}>
            {categories.map((category) => (
              <li key={category.slug}>
                <Link href={categoryHref(category.slug)} className={styles.category}>
                  {category.name}
                </Link>
                {category.children.length > 0 && (
                  <ul className={styles.children}>
                    {category.children.map((child) => (
                      <li key={child.slug}>
                        <Link href={categoryHref(child.slug)}>{child.name}</Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </nav>

        <ul className={styles.secondary}>
          <li>
            <Link href={SEARCH_HREF}>Pretraga</Link>
          </li>
          <li>
            <AccountLink />
          </li>
        </ul>
      </dialog>
    </>
  );
}
