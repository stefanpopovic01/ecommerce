import styles from "@/app/nalog/auth.module.css";

/** Beside the login and registration forms: what an account actually does here. */
export function AccountBenefits() {
  return (
    <aside className={styles.aside} aria-labelledby="benefits-title">
      <h2 id="benefits-title" className={styles.asideTitle}>
        Šta dobijate sa nalogom
      </h2>
      <ul className={styles.benefits}>
        <li>Sve Vaše porudžbine i njihov status na jednom mestu.</li>
        <li>Adresa i telefon se sami popunjavaju pri poručivanju.</li>
        <li>Istu korpu vidite i na telefonu i na računaru.</li>
      </ul>
    </aside>
  );
}
