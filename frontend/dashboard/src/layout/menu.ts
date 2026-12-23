/**
 * The panel's sections, in one list: the menu is built from it and so are the routes
 * (App.tsx), so a section's address, name and permission can't drift apart. Each needs
 * the permission its list endpoint asks for (GET needs view_, StrictModelPermissions in
 * backend/core/permissions.py), so whoever sees a section can also load it.
 */
export type Section = {
  label: string;
  path: string;
  permission: string;
  /** One line on the home page. */
  description: string;
};

export type MenuGroup = {
  label: string;
  sections: Section[];
};

export const MENU: MenuGroup[] = [
  {
    label: "Prodaja",
    sections: [
      {
        label: "Porudžbine",
        path: "/porudzbine",
        permission: "orders.view_order",
        description: "Nove porudžbine, pakovanje, slanje i povraćaji.",
      },
      {
        label: "Popusti",
        path: "/popusti",
        permission: "discounts.view_discountcode",
        description: "Kodovi za popust i koliko su puta iskorišćeni.",
      },
      {
        label: "Dostava",
        path: "/dostava",
        permission: "shipping.view_shippingmethod",
        description: "Načini dostave i njihove cene.",
      },
    ],
  },
  {
    label: "Katalog",
    sections: [
      {
        label: "Proizvodi",
        path: "/proizvodi",
        permission: "catalog.view_product",
        description: "Proizvodi, varijante, cene i fotografije.",
      },
      {
        label: "Zalihe",
        path: "/zalihe",
        permission: "catalog.view_inventory",
        description: "Stanje na lageru i proizvodi kojih je malo.",
      },
      {
        label: "Kategorije",
        path: "/kategorije",
        permission: "catalog.view_category",
        description: "Kategorije u kojima su proizvodi u prodavnici.",
      },
      {
        label: "Kolekcije",
        path: "/kolekcije",
        permission: "catalog.view_collection",
        description: "Izdvojeni izbori proizvoda.",
      },
    ],
  },
  {
    label: "Nalozi",
    sections: [
      {
        label: "Korisnici",
        path: "/korisnici",
        permission: "accounts.view_user",
        description: "Kupci i zaposleni, pozivnice za nove zaposlene.",
      },
    ],
  },
];

export const SECTIONS: Section[] = MENU.flatMap((group) => group.sections);
