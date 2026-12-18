import type { FieldErrors } from "@/lib/checkout";

import { FormField } from "./FormField";
import styles from "./Checkout.module.css";

export type AddressValues = {
  full_name?: string;
  line1?: string;
  line2?: string;
  postal_code?: string;
  city?: string;
};

type Props = {
  section: "shipping" | "billing";
  errors: FieldErrors;
  defaults?: AddressValues | null; // a saved address to start from; the fields stay editable
};

/**
 * One address: the delivery address or the billing one. Inputs are named like the API's
 * fields ("shipping_address.city"), so reading the form and placing an error back on its
 * field both use the same names. The "shipping"/"billing" in autocomplete tells phones and
 * password managers which saved address goes where.
 */
export function AddressFields({ section, errors, defaults }: Props) {
  const prefix = `${section}_address`;
  const field = (name: keyof AddressValues) => ({
    name: `${prefix}.${name}`,
    error: errors[`${prefix}.${name}`],
    defaultValue: defaults?.[name] ?? "",
  });

  return (
    <div className={styles.fields}>
      <FormField label="Ime i prezime" {...field("full_name")} autoComplete={`${section} name`} required maxLength={256} />
      <FormField label="Ulica i broj" {...field("line1")} autoComplete={`${section} address-line1`} required maxLength={256} />
      <FormField
        label="Stan, sprat, ulaz"
        {...field("line2")}
        autoComplete={`${section} address-line2`}
        maxLength={256}
      />
      <div className={styles.pair}>
        <FormField
          label="Poštanski broj"
          {...field("postal_code")}
          autoComplete={`${section} postal-code`}
          inputMode="numeric"
          required
          maxLength={64}
        />
        <FormField label="Mesto" {...field("city")} autoComplete={`${section} address-level2`} required maxLength={256} />
      </div>
    </div>
  );
}

/** The address as the API wants it. Delivery is within Serbia only (SHIPPING_COUNTRIES). */
export function readAddress(form: FormData, section: "shipping" | "billing") {
  const value = (name: string) => String(form.get(`${section}_address.${name}`) ?? "").trim();
  return {
    full_name: value("full_name"),
    line1: value("line1"),
    line2: value("line2"),
    postal_code: value("postal_code"),
    city: value("city"),
    country: "RS" as const,
  };
}
