import { Link } from "react-router";

import { useCan, useStaff } from "../auth/staff";
import { PageHeader } from "../components/PageHeader";
import { SECTIONS } from "../layout/menu";

import styles from "./HomePage.module.css";

// For now: the sections this person can use. When the backend has a stats endpoint,
// today's numbers go here too.
export function HomePage() {
  const { state } = useStaff();
  const can = useCan();
  if (state.status !== "staff") return null; // RequireStaff lets only staff in

  const firstName = state.staff.first_name;
  const sections = SECTIONS.filter((section) => can(section.permission));

  return (
    <>
      <PageHeader title={firstName ? `Zdravo, ${firstName}` : "Početna"} />
      {sections.length > 0 ? (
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
      ) : (
        <p>Vaša uloga još nema pristup nijednom delu panela. Javite se administratoru.</p>
      )}
    </>
  );
}
