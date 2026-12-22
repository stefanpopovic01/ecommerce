/**
 * The shop's legal and help pages: what Serbian law asks a webshop to tell its customers
 * (Zakon o zaštiti potrošača, Zakon o elektronskoj trgovini, Zakon o zaštiti podataka o
 * ličnosti). Like shop.ts, this is the shop's content, not code: a new client gets their
 * own texts here, written or checked by their lawyer or accountant.
 *
 * A section's body is a list of blocks: a string is a paragraph, a list of strings is a
 * bulleted list, { form: [...] } is a form to copy and fill in (one line per field), and
 * SHIPPING_METHODS is replaced by the shop's live shipping methods and
 * prices from the API (so the page never shows a price the admin has since changed).
 */
import { shop } from "./shop";

export const SHIPPING_METHODS = "shipping-methods";

export type LegalBlock = string | string[] | { form: string[] } | typeof SHIPPING_METHODS;

export type LegalSection = {
  id: string; // the anchor in the page's contents list: #pravo-na-odustanak
  heading: string;
  body: LegalBlock[];
};

export type LegalPage = {
  slug: string;
  title: string;
  description: string; // for search results
  updated: string; // ISO date of the last change, shown on the page
  sections: LegalSection[];
};

const { company, contact } = shop;

export const legalPages: LegalPage[] = [
  {
    slug: "dostava-i-placanje",
    title: "Dostava i plaćanje",
    description: `Kako, gde i za koliko stižu porudžbine iz radnje ${shop.name}, i kako se plaćaju.`,
    updated: "2026-12-21",
    sections: [
      {
        id: "nacini-isporuke",
        heading: "Načini isporuke",
        body: [
          "Porudžbinu možete dobiti na kućnu adresu ili je preuzeti lično. Cene važe za celu porudžbinu, bez obzira na broj proizvoda:",
          SHIPPING_METHODS,
          "Dostavljamo samo na adrese u Srbiji.",
        ],
      },
      {
        id: "rok-isporuke",
        heading: "Rok isporuke",
        body: [
          "Porudžbine primljene radnim danom do 12 časova šaljemo istog dana, a kasnije primljene sledećeg radnog dana. Kurir paket najčešće donosi sledećeg radnog dana, a najkasnije za dva do tri radna dana od slanja.",
          "Pre slanja Vas zovemo da potvrdimo porudžbinu, a kurir Vas zove pre dostave. Zato je broj telefona obavezan pri poručivanju.",
        ],
      },
      {
        id: "placanje",
        heading: "Plaćanje",
        body: [
          "Plaćate pouzećem: iznos porudžbine dajete kuriru gotovinom kada Vam donese paket, ili ga plaćate u radnji ako porudžbinu preuzimate lično.",
          "Sve cene su u dinarima i uključuju PDV. Ukupan iznos, sa dostavom, vidite pre nego što pošaljete porudžbinu. Uz svaku porudžbinu dobijate fiskalni račun.",
        ],
      },
      {
        id: "preuzimanje-paketa",
        heading: "Kada stigne paket",
        body: [
          "Pregledajte paket pred kurirom. Ako je ambalaža vidno oštećena, ne morate da ga preuzmete; ako ga preuzmete, zamolite kurira da oštećenje zapiše.",
          "Ako u paketu nešto nedostaje ili je oštećeno, javite nam se što pre, a najkasnije u roku od dva dana, sa brojem porudžbine i fotografijama. Rešićemo to kao reklamaciju.",
        ],
      },
    ],
  },
  {
    slug: "povracaj-i-reklamacije",
    title: "Povraćaj i reklamacije",
    description: `Kako odustati od kupovine u roku od 14 dana i kako prijaviti reklamaciju u radnji ${shop.name}.`,
    updated: "2026-12-21",
    sections: [
      {
        id: "pravo-na-odustanak",
        heading: "Odustanak od kupovine u roku od 14 dana",
        body: [
          "Kupovinom preko interneta imate pravo da odustanete od ugovora u roku od 14 dana od dana kada ste primili paket, bez navođenja razloga i bez ikakvih troškova osim troška vraćanja proizvoda.",
          "Da biste odustali, pošaljite nam jasnu izjavu o odustanku: dovoljan je mejl, a možete koristiti i obrazac ispod. Rok je ispoštovan ako izjavu pošaljete pre nego što istekne 14 dana.",
        ],
      },
      {
        id: "vracanje-proizvoda",
        heading: "Vraćanje proizvoda i novca",
        body: [
          "Proizvod nam vratite najkasnije 14 dana od dana kada ste nam poslali izjavu o odustanku. Trošak vraćanja snosite Vi, a uputstvo za slanje dobijate u odgovoru na mejl.",
          "Novac, zajedno sa troškom prvobitne dostave, vraćamo najkasnije 14 dana od dana kada smo primili Vašu izjavu, na tekući račun koji nam navedete. Povraćaj možemo odložiti dok ne primimo proizvod.",
          "Proizvod treba da bude nekorišćen, u originalnom pakovanju. Za umanjenu vrednost proizvoda zbog rukovanja koje nije neophodno da biste ga pregledali odgovarate Vi.",
        ],
      },
      {
        id: "izuzeci",
        heading: "Kada odustanak nije moguć",
        body: [
          "Kozmetika je proizvod u zapečaćenom pakovanju koji iz higijenskih razloga i radi zaštite zdravlja ne može da se vrati kada je zaštitni pečat otvoren nakon isporuke. Zato odustanak važi samo za neotvorene proizvode sa netaknutim pečatom ili folijom.",
        ],
      },
      {
        id: "obrazac",
        heading: "Obrazac za odustanak od ugovora",
        body: [
          "Popunite i pošaljite ovaj obrazac samo ako želite da odustanete od ugovora.",
          {
            form: [
              `Prima: ${company.legalName}, ${company.city}, ${contact.email}`,
              "Ovim obaveštavam da odustajem od ugovora o prodaji sledeće robe: ______",
              "Broj porudžbine: ______",
              "Datum prijema robe: ______",
              "Ime i prezime: ______",
              "Adresa: ______",
              "Broj tekućeg računa za povraćaj novca: ______",
              "Datum: ______",
            ],
          },
        ],
      },
      {
        id: "reklamacije",
        heading: "Reklamacije",
        body: [
          "Ako proizvod nije onakav kakav treba da bude (oštećen je, nije onaj koji ste poručili, ili mu je istekao rok trajanja), imate pravo na reklamaciju u roku od dve godine od dana prijema.",
          `Reklamaciju pošaljite na ${contact.email}, sa brojem porudžbine, opisom problema i fotografijama. Prijem potvrđujemo odmah, odgovor sa predlogom rešenja šaljemo najkasnije u roku od 8 dana, a reklamaciju rešavamo najkasnije u roku od 15 dana od prijema.`,
          "Možete birati između zamene proizvoda, povraćaja novca ili umanjenja cene. Ako se reklamacija usvoji, sve troškove, uključujući slanje, snosimo mi.",
        ],
      },
    ],
  },
  {
    slug: "uslovi-kupovine",
    title: "Uslovi kupovine",
    description: `Uslovi pod kojima se kupuje u internet radnji ${shop.name}.`,
    updated: "2026-12-21",
    sections: [
      {
        id: "opste",
        heading: "Opšte odredbe",
        body: [
          `Ovi uslovi važe za svaku kupovinu u internet radnji ${shop.name}. Poručivanjem potvrđujete da ste ih pročitali i da ih prihvatate. Na sve što ovde nije navedeno primenjuju se propisi Republike Srbije, pre svega Zakon o zaštiti potrošača i Zakon o elektronskoj trgovini.`,
        ],
      },
      {
        id: "prodavac",
        heading: "Prodavac",
        body: [
          [
            `Naziv: ${company.legalName}`,
            `Sedište: ${company.city}`,
            `PIB: ${company.pib}`,
            `Matični broj: ${company.registrationNumber}`,
            `Email: ${contact.email}`,
          ],
        ],
      },
      {
        id: "proizvodi-i-cene",
        heading: "Proizvodi i cene",
        body: [
          "Sve cene su u dinarima i uključuju PDV. Važi cena prikazana u trenutku slanja porudžbine; ako se cena promeni dok poručujete, pre slanja Vam pokazujemo novi iznos.",
          "Trudimo se da opisi i fotografije budu tačni. Boja na ekranu može malo da se razlikuje od stvarne, a pakovanje se ponekad menja bez promene sastava.",
        ],
      },
      {
        id: "porucivanje",
        heading: "Poručivanje",
        body: [
          "Porudžbinu šaljete dugmetom „Poruči”, sa ili bez naloga. Odmah zatim dobijate mejl sa brojem i sadržajem porudžbine.",
          "Ugovor je zaključen kada porudžbinu potvrdimo telefonom ili mejlom. Ako proizvod u međuvremenu nije na stanju ili porudžbinu ne možemo da isporučimo, javljamo Vam se i porudžbina se ne naplaćuje.",
        ],
      },
      {
        id: "placanje-i-isporuka",
        heading: "Plaćanje i isporuka",
        body: [
          "Plaćanje je pouzećem. Načine, cene i rokove isporuke opisuje stranica „Dostava i plaćanje”.",
        ],
      },
      {
        id: "odustanak-i-reklamacije",
        heading: "Odustanak i reklamacije",
        body: [
          "Od kupovine možete odustati u roku od 14 dana od prijema, a reklamaciju prijaviti u roku od dve godine. Sve o tome opisuje stranica „Povraćaj i reklamacije”.",
        ],
      },
      {
        id: "sporovi",
        heading: "Rešavanje sporova",
        body: [
          `Ako imate primedbu, pišite nam na ${contact.email}; odgovaramo najkasnije u roku od 8 dana.`,
          "Ako spor ne rešimo dogovorom, možete pokrenuti vansudsko rešavanje potrošačkog spora pred telom sa liste koju vodi ministarstvo nadležno za trgovinu, ili se obratiti nadležnom sudu.",
        ],
      },
      {
        id: "izmene",
        heading: "Izmene uslova",
        body: [
          "Uslove možemo da menjamo; datum poslednje izmene je naveden na vrhu ove stranice. Za svaku porudžbinu važe uslovi koji su važili u trenutku njenog slanja.",
        ],
      },
    ],
  },
  {
    slug: "privatnost",
    title: "Privatnost",
    description: `Koje podatke ${shop.name} prikuplja, zašto, koliko ih čuva i koja su Vaša prava.`,
    updated: "2026-12-21",
    sections: [
      {
        id: "rukovalac",
        heading: "Ko obrađuje Vaše podatke",
        body: [
          `Rukovalac podacima je ${company.legalName}, ${company.city}, PIB ${company.pib}. Za sva pitanja o podacima pišite na ${contact.email}.`,
        ],
      },
      {
        id: "podaci",
        heading: "Koje podatke prikupljamo",
        body: [
          [
            "Pri poručivanju: ime i prezime, email, broj telefona, adresu za dostavu i račun, napomenu i sadržaj porudžbine.",
            "Ako napravite nalog: ime, prezime, email, telefon i sačuvane adrese. Lozinku čuvamo samo u obliku koji ne može da se pročita, pa je ni mi ne znamo.",
            "Ako se prijavite preko Google naloga: ime i email koje nam Google prosledi. Dugme za tu prijavu dolazi sa Googleovih servera, pa na stranicama za prijavu i registraciju Google vidi Vašu IP adresu, čak i ako ga ne kliknete.",
            "Tehnički: IP adresu i vreme zahteva, u zapisima servera, radi bezbednosti i otklanjanja grešaka.",
          ],
        ],
      },
      {
        id: "svrha",
        heading: "Zašto ih koristimo",
        body: [
          [
            "Da bismo isporučili porudžbinu i javili Vam se u vezi sa njom (izvršenje ugovora).",
            "Da bismo vodili Vaš nalog, ako ste ga napravili (izvršenje ugovora).",
            "Da bismo izdali račun i čuvali knjigovodstvenu dokumentaciju (zakonska obaveza).",
            "Da bismo zaštitili radnju od zloupotreba, na primer lažnih porudžbina (legitimni interes).",
          ],
          "Ne šaljemo reklamne mejlove i ne prodajemo podatke nikome.",
        ],
      },
      {
        id: "primaoci",
        heading: "Kome ih prosleđujemo",
        body: [
          "Samo onima bez kojih porudžbina ne može da stigne do Vas: kurirskoj službi (ime, adresa, telefon), pružaocu usluge slanja mejlova, kompanijama koje nam pružaju serverski prostor i knjigovođi. Svi oni podatke smeju da koriste samo za tu namenu.",
        ],
      },
      {
        id: "cuvanje",
        heading: "Koliko ih čuvamo",
        body: [
          [
            "Podatke iz naloga: dok nalog postoji. Nalog možete obrisati sami, na stranici „Nalog”.",
            "Podatke o porudžbinama: onoliko koliko propisi o računovodstvu i porezima zahtevaju, i kada obrišete nalog.",
            "Korpu: najviše šest meseci od poslednje promene (tako je podešeno automatsko čišćenje starih korpi).",
          ],
        ],
      },
      {
        id: "kolacici",
        heading: "Kolačići i lokalno skladište",
        body: [
          "Koristimo samo ono bez čega radnja ne radi: kolačiće za prijavu na nalog i za zaštitu formulara, i zapis u pregledaču koji pamti Vašu korpu. Ne koristimo kolačiće za analitiku ni za reklame, pa za njih ne tražimo pristanak.",
        ],
      },
      {
        id: "prava",
        heading: "Vaša prava",
        body: [
          "Imate pravo da saznate koje podatke o Vama imamo, da tražite njihovu ispravku ili brisanje, ograničenje obrade i prenos podataka, i da uložite prigovor na obradu. Zahtev pošaljite mejlom; odgovaramo najkasnije u roku od 30 dana.",
          "Ako smatrate da Vaše podatke obrađujemo nezakonito, imate pravo da podnesete pritužbu Povereniku za informacije od javnog značaja i zaštitu podataka o ličnosti.",
        ],
      },
      {
        id: "zastita",
        heading: "Zaštita podataka",
        body: [
          "Veza sa radnjom je šifrovana, lozinke se čuvaju samo u nečitljivom obliku, a podacima pristupaju samo zaposleni kojima su potrebni za posao.",
        ],
      },
    ],
  },
];

export function findLegalPage(slug: string) {
  return legalPages.find((page) => page.slug === slug);
}

export function legalHref(slug: string) {
  return `/${slug}`;
}
