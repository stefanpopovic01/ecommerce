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

  /**
   * The home page's "ingredients" section: a skin diagram where each ingredient shows how
   * deep it works. For skincare shops only: leave `items` empty and the section isn't shown.
   *
   * depth: "surface", "epidermis", "epidermis-dermis" or "dermis" (where the glow appears).
   * product: the slug of the product that has it; its photo, name and price come from the
   * API. If that product is missing or hidden, the ingredient is shown without a product.
   *
   * Cosmetics may not promise medical effects: describe how the skin looks and feels.
   */
  ingredients: {
    title: "Sastojci, sloj po sloj",
    intro: "Svaki sastojak ima svoj posao i svoj sloj kože. Izaberi jedan i pogledaj dokle stiže.",
    items: [
      {
        name: "Hijaluronska kiselina",
        job: "Vlaga",
        text: "Vezuje vodu i zadržava je na površini kože, pa koža odmah izgleda punije i glađe.",
        depth: "surface",
        when: "Ujutru i uveče",
        product: "hijaluronski-serum",
      },
      {
        name: "Vitamin C",
        job: "Ujednačen ten",
        text: "Antioksidans koji štiti kožu od dnevnih uticaja i vremenom ujednačava ten. Najbolje deluje ujutru, ispod kreme sa SPF zaštitom.",
        depth: "epidermis",
        when: "Ujutru",
        product: "serum-sa-vitaminom-c",
      },
      {
        name: "Niacinamid",
        job: "Barijera i pore",
        text: "Jača zaštitnu barijeru kože, smiruje crvenilo i smanjuje izgled proširenih pora.",
        depth: "epidermis",
        when: "Ujutru i uveče",
        product: "serum-sa-niacinamidom",
      },
      {
        name: "Retinol",
        job: "Obnavljanje",
        text: "Ubrzava obnavljanje kože, pa ona vremenom postaje glađa i ujednačenija. Uvodi se postepeno, dva do tri puta nedeljno.",
        depth: "epidermis-dermis",
        when: "Uveče",
        product: "nocni-serum-sa-retinolom",
      },
      {
        name: "Peptidi",
        job: "Čvrstina",
        text: "Kratki lanci aminokiselina koji pomažu koži da izgleda čvršće i elastičnije.",
        depth: "dermis",
        when: "Ujutru i uveče",
        product: "peptidni-serum",
      },
    ],
  },

  /**
   * The home page's "about us" section: a full-width photo (a Cloudinary public_id) with
   * the shop's short story on a card. Placeholder text until the client writes her own;
   * it doesn't say the shop makes its products, since that's for the client to claim.
   *
   * imagePosition: which part of the photo stays in view when the band crops it, as in CSS
   * object-position ("center 70%" keeps the lower part). Depends on where the subject is.
   */
  about: {
    image: "site/about-bottles",
    imageAlt: "Bočice seruma i teglice sa bambusovim poklopcem na lanenom stolnjaku",
    imagePosition: "60% 72%",
    title: "O nama",
    text: [
      "Odsjaj je nastao iz jednostavne ideje: nega kože ne mora da bude komplikovana. Zato biramo nekoliko proverenih sastojaka i proizvode sa jasnim sastavom, bez suvišnih koraka i velikih obećanja.",
      "Svaki proizvod u ponudi smo prvo sami isprobali, a uz svaki piše šta radi i kada se koristi. Ako ti nešto nije jasno, piši nam i odgovorićemo lično.",
    ],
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
