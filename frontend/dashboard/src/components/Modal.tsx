import { useEffect, type ReactNode, type RefObject } from "react";

import styles from "./Modal.module.css";

/**
 * A dialog over the page: the browser's own <dialog>, opened as a modal once it's on the
 * page. The browser keeps focus inside it, closes it on Esc and puts focus back on the
 * button that opened it. Close it with ref.current.close(); onClose runs either way.
 * Its form classes (styles.form, .label, .hint, .buttons…) come with it.
 */
export function Modal({
  ref,
  labelledBy,
  busy,
  wide,
  onClose,
  children,
}: {
  ref: RefObject<HTMLDialogElement | null>;
  labelledBy: string;
  /** A request is running: Esc would hide a dialog whose result is still coming. */
  busy: boolean;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    ref.current?.showModal();
  }, [ref]);

  return (
    <dialog
      ref={ref}
      className={wide ? `${styles.dialog} ${styles.wide}` : styles.dialog}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onCancel={(event) => busy && event.preventDefault()}
    >
      {children}
    </dialog>
  );
}
