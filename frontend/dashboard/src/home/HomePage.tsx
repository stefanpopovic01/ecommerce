import { useState } from "react";
import { Link } from "react-router";

import { useCan, useStaff } from "../auth/staff";
import { PageHeader } from "../components/PageHeader";
import { SECTIONS } from "../layout/menu";
import { formatLongDay } from "../lib/format";
import { DailyChart } from "./DailyChart";
import { LowStock } from "./LowStock";
import { OrderFigures } from "./OrderFigures";
import { TodoList } from "./TodoList";

import styles from "./HomePage.module.css";

/**
 * What to do now, and how the shop is doing. Each block is shown, and asks the API, only
 * if this person may see what it shows: the order blocks need orders.view_order, the
 * stock list catalog.view_inventory. Each loads and fails on its own, so a slow or
 * broken one doesn't hold up the rest.
 */
export function HomePage() {
  const { state } = useStaff();
  const can = useCan();
  const [today] = useState(() => new Date()); // read once, not on every render
  if (state.status !== "staff") return null; // RequireStaff lets only staff in

  const firstName = state.staff.first_name;
  const seesOrders = can("orders.view_order");
  const seesStock = can("catalog.view_inventory");

  return (
    <>
      <PageHeader title={firstName ? `Zdravo, ${firstName}` : "Početna"} />
      <p className={styles.today}>{formatLongDay(today)}</p>

      {seesOrders && (
        <>
          <OrderFigures />
          {/* The to-do list first: on a phone it comes before the chart. On a wide screen
              it moves to the right-hand column (grid areas in the CSS). */}
          <div className={styles.layout}>
            <TodoList />
            <DailyChart />
          </div>
        </>
      )}
      {seesStock && <LowStock />}
      {!seesOrders && !seesStock && <SectionList />}
    </>
  );
}

/** For a role that sees neither orders nor stock: the sections it can open. */
function SectionList() {
  const can = useCan();
  const sections = SECTIONS.filter((section) => can(section.permission));

  if (sections.length === 0) {
    return <p>Vaša uloga još nema pristup nijednom delu panela. Javite se administratoru.</p>;
  }
  return (
    <ul className={styles.list}>
      {sections.map((section) => (
        <li key={section.path}>
          <Link to={section.path} className={styles.item}>
            <span className={styles.label}>{section.label}</span>
            <span className={styles.description}>{section.description}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
