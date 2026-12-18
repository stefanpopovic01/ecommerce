import styles from "./FormField.module.css";
import type { SavedAddress } from "./useSavedAddresses";

export const NEW_ADDRESS = "new";

type Props = {
  id: string;
  addresses: SavedAddress[];
  value: string; // an address id, or NEW_ADDRESS
  onChange: (value: string) => void;
};

/**
 * At checkout, for a logged-in customer with saved addresses: pick one, and the address
 * fields below are filled from it (and stay editable). A plain <select>: on phones it opens
 * the system's own picker, and it needs nothing extra to work with a keyboard.
 */
export function SavedAddressPicker({ id, addresses, value, onChange }: Props) {
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        Sačuvana adresa
      </label>
      <select id={id} className={styles.input} value={value} onChange={(event) => onChange(event.target.value)}>
        {addresses.map((address) => (
          <option key={address.id} value={address.id}>
            {address.label ? `${address.label}: ` : ""}
            {address.line1}, {address.city}
          </option>
        ))}
        <option value={NEW_ADDRESS}>Nova adresa</option>
      </select>
    </div>
  );
}
