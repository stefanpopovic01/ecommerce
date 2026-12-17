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
  tagline: "Nega kože sa sastojcima koje razumete, bez suvišnih koraka.",
  locale: "sr-RS",
  currency: "RSD",

  /**
   * The big first screen of the home page. `video` is a Cloudinary public_id; any clip
   * works, it's cropped to fill the screen. Keep it short, slow and without sound.
   */
  hero: {
    video: "site/hero-serum",
    title: "Nega koja vraća koži njen prirodni odsjaj",
    text: "Serumi, kreme i ulja sa sastojcima koje razumete. Malo proizvoda, svaki sa jasnom svrhom.",
    primary: { label: "Pogledaj proizvode", href: "/proizvodi" },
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
    intro: "Svaki sastojak ima svoj posao i svoj sloj kože. Izaberite jedan i pogledajte dokle stiže.",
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
      "Svaki proizvod u ponudi smo prvo sami isprobali, a uz svaki piše šta radi i kada se koristi. Ako Vam nešto nije jasno, pišite nam i odgovorićemo lično.",
    ],
  },

  /**
   * The home page's FAQ: a photo beside the questions. The answers about delivery prices
   * repeat what the shipping methods in the admin say: change them together.
   */
  faq: {
    title: "Česta pitanja",
    image: "site/faq",
    imageAlt: "Bočica od tamnog stakla sa kapaljkom i ružičasto cveće na drvenom tanjiru",
    imagePosition: "55% center",
    items: [
      {
        question: "Koliko košta dostava?",
        answer:
          "Dostava na adresu kurirskom službom košta 450 dinara, a za porudžbine od 5.000 dinara je besplatna. Porudžbinu možete i lično da preuzmete u Beogradu, bez troškova dostave.",
      },
      {
        question: "Koliko brzo stiže porudžbina?",
        answer:
          "Porudžbine primljene radnim danom do 12 časova šaljemo istog dana. Kurir ih najčešće donosi sledećeg radnog dana, a najkasnije za dva do tri radna dana.",
      },
      {
        question: "Kako se plaća?",
        answer: "Plaćate pouzećem: iznos porudžbine dajete kuriru kada Vam donese paket.",
      },
      {
        question: "Kako da pratim porudžbinu?",
        answer:
          "Čim pošaljemo paket, stiže Vam mejl sa brojem pošiljke i linkom ka porudžbini, gde u svakom trenutku vidite dokle je stigla.",
      },
      {
        question: "Mogu li da vratim proizvod?",
        answer:
          "Imate 14 dana od prijema paketa da odustanete od kupovine, bez navođenja razloga. Proizvod treba da bude neotvoren i u originalnom pakovanju, jer otvorenu kozmetiku iz higijenskih razloga ne možemo da primimo nazad. Pišite nam i poslaćemo Vam uputstvo za povrat, a novac vraćamo najkasnije 14 dana od Vašeg zahteva.",
      },
      {
        question: "Kako da izaberem proizvod za svoju kožu?",
        answer:
          "Na stranici svakog proizvoda piše šta radi, za koga je i kako se koristi. Ako i dalje ne znate šta da izaberete, pišite nam, opišite svoju kožu i predložićemo Vam rutinu.",
      },
      {
        question: "Mogu li da kombinujem vitamin C i retinol?",
        answer:
          "Možete, ali ne u isto vreme: vitamin C koristite ujutru, a retinol uveče. Tako svaki sastojak radi svoj posao, a koža ih lakše podnosi.",
      },
      {
        question: "Kako da čuvam proizvode?",
        answer:
          "Na sobnoj temperaturi, dalje od direktnog sunca. Na pakovanju je znak otvorene teglice sa brojem meseci (na primer 6M): toliko dugo je proizvod dobar posle otvaranja.",
      },
    ],
  },

  /**
   * The last section of the home page, just above the footer: a photo under a plum veil,
   * a short line and one button. The text sits on the left, so pick a photo whose subject
   * is on the right; imagePosition works as in `about`.
   */
  cta: {
    image: "site/cta",
    imagePosition: "60% center",
    title: "Počnite sa jednim serumom",
    text: "Ne treba Vam deset proizvoda. Izaberite jedan za ono što Vam je najvažnije, a ostalo dodajte kad Vam koža zatraži.",
    button: { label: "Pogledaj proizvode", href: "/proizvodi" },
  },

  /**
   * The page with every product (/proizvodi). With "Na akciji" ticked (where the home
   * page's sale row leads) it takes the sale heading instead.
   */
  allProducts: {
    title: "Svi proizvodi",
    text: "Cela ponuda na jednom mestu. Suzite izbor po kategoriji ili ceni.",
    saleTitle: "Na akciji",
    saleText: "Snižene cene, dok traju zalihe.",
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
