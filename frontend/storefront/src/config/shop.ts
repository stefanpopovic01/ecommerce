/**
 * Everything that belongs to one shop rather than to the code: name, wording, contact and
 * company details. A new client means editing this file and src/app/theme.css; components
 * read from here and never hardcode a shop's details.
 *
 * The company details below are invented, for building and showing the shop. Serbian law
 * requires the seller's real details on a webshop, so they must be replaced before launch.
 * The PIB and registration number deliberately fail their check digits, so they can't
 * belong to a real company.
 */
export const shop = {
  name: "Odsjaj",
  /** One sentence, used for search results and link previews. */
  description: "Serumi, kreme i ulja za svakodnevnu negu kože, sa jasnim sastavom i bez suvišnog.",
  /** The footer's short line about the brand. */
  tagline: "Nega kože sa sastojcima koje razumeš, bez suvišnih koraka.",
  locale: "sr-RS",
  currency: "RSD",

  /**
   * The big first screen of the home page. `video` is a Cloudinary public_id; any clip
   * works, it's cropped to fill the screen. Keep it short, slow and without sound.
   */
  hero: {
    video: "site/hero-serum",
    title: "Nega koja vraća koži njen prirodni odsjaj",
    text: "Serumi, kreme i ulja sa sastojcima koje razumeš. Malo proizvoda, svaki sa jasnom svrhom.",
    primary: { label: "Pogledaj negu lica", href: "/kategorija/nega-lica" },
    secondary: { label: "Nega tela", href: "/kategorija/nega-tela" },
  },

  contact: {
    email: "kontakt@odsjaj.rs",
  },

  company: {
    legalName: "Odsjaj d.o.o.",
    city: "Beograd",
    pib: "112847309",
    registrationNumber: "21874658",
  },
} as const;
