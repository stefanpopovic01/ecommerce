import type { ReactNode } from "react";

import styles from "./PageHeader.module.css";

/**
 * The top of every panel page: its heading, and the browser tab's title to match (React
 * moves a <title> rendered anywhere into <head>). Buttons for the whole page go in children.
 */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className={styles.header}>
      <title>{`${title} – Odsjaj panel`}</title>
      <h1>{title}</h1>
      {children && <div className={styles.actions}>{children}</div>}
    </header>
  );
}
