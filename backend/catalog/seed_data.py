"""
The starter catalog that `manage.py seed_catalog` loads: a skincare shop.

Plain data, no logic, so another shop gets its own catalog by replacing this file.
Attribute keys are written as the shop shows them ("Zapremina", "Tip kože"), so the
storefront can print them as labels without knowing the niche.

Photos are free stock photos (Pexels and Unsplash: free for commercial use, no attribution
required), mostly from one photographer so the shop looks like one brand. Each is
(photo id, full image URL, photographer, alt text) and is uploaded to Cloudinary on the
first seed. Every one was checked to show no real brand.
"""
from decimal import Decimal

# (name, slug) -> subcategories. A top-level category with no children is a leaf.
CATEGORIES = {
    ("Nega lica", "nega-lica"): [
        ("Čišćenje", "ciscenje"),
        ("Serumi i ulja", "serumi-i-ulja"),
        ("Kreme", "kreme"),
        ("Maske", "maske"),
    ],
    ("Nega tela", "nega-tela"): [],
    ("Setovi", "setovi"): [],
}

# slug -> collection; products are listed in display order. show_on_home makes it a homepage row.
COLLECTIONS = {
    "najprodavanije": dict(
        name="Najprodavanije",
        description="Proizvodi kojima se kupci najčešće vraćaju.",
        show_on_home=True,
        products=[
            "serum-sa-vitaminom-c", "hijaluronski-serum", "nocna-krema-sa-ceramidima",
            "nocni-serum-sa-retinolom", "serum-sa-niacinamidom",
        ],
    ),
    "pokloni": dict(
        name="Pokloni",
        description="Setovi i omiljeni proizvodi koji se lepo poklanjaju.",
        products=["set-jutarnji-ritual", "set-vecernji-ritual", "ulje-za-lice-od-sipka", "krema-za-ruke"],
    ),
}


def volume(sku, ml, price, stock, compare_at_price=None):
    """One variant per bottle size."""
    return {
        "sku": sku,
        "price": Decimal(price),
        "compare_at_price": Decimal(compare_at_price) if compare_at_price else None,
        "attributes": {"Zapremina": f"{ml} ml"},
        "stock": stock,
    }


def single(sku, price, stock, compare_at_price=None):
    """A product sold in one form only: no options to choose."""
    return {
        "sku": sku,
        "price": Decimal(price),
        "compare_at_price": Decimal(compare_at_price) if compare_at_price else None,
        "stock": stock,
    }


# Photo URLs: 2000 px wide is enough for any screen; Cloudinary resizes on delivery.
def pexels(photo_id):
    return f"https://images.pexels.com/photos/{photo_id}/pexels-photo-{photo_id}.jpeg?auto=compress&w=2000"


def unsplash(path):
    return f"https://images.unsplash.com/{path}?w=2000&q=85&fm=jpg"


# Pictures for the homepage category tiles: category slug -> (photo id, URL, photographer).
# Photos no product uses, so the tiles don't repeat the product cards. Subcategories have none.
CATEGORY_IMAGES = {
    "nega-lica": ("pexels-8101533", pexels(8101533), "Polina Tankilevitch"),
    "nega-tela": ("pexels-8101520", pexels(8101520), "Polina Tankilevitch"),
    "setovi": ("pexels-8101148", pexels(8101148), "Polina Tankilevitch"),
}


PRODUCTS = [
    dict(
        name="Hijaluronski serum",
        slug="hijaluronski-serum",
        category="serumi-i-ulja",
        description=(
            "Lagani serum sa tri veličine molekula hijaluronske kiseline koji vlaži površinu kože "
            "i dublje slojeve. Brzo se upija, ne ostavlja lepljiv trag i lepo se slaže sa kremom "
            "i šminkom. Koža je posle nanošenja punija, mekša i sveža tokom celog dana."
        ),
        attributes={
            "Tip kože": "Sve vrste kože, posebno suva i dehidrirana",
            "Ključni sastojci": "Hijaluronska kiselina 2%, pantenol, aloja vera",
            "Upotreba": "Ujutru i uveče nanesite 3–4 kapi na blago vlažnu kožu, pa nastavite kremom.",
        },
        variants=[volume("HS-30", 30, "2690.00", 24), volume("HS-50", 50, "3790.00", 12)],
        images=[
            ("pexels-8101511", pexels(8101511), "Polina Tankilevitch",
             "Tri bočice seruma sa kapaljkom na lanenom stolnjaku"),
            ("pexels-8101523", pexels(8101523), "Polina Tankilevitch",
             "Bočice seruma u senci grančica na beloj tkanini"),
        ],
    ),
    dict(
        name="Serum sa vitaminom C 15%",
        slug="serum-sa-vitaminom-c",
        category="serumi-i-ulja",
        description=(
            "Stabilan oblik vitamina C u koncentraciji od 15%, uz vitamin E i ferulinsku kiselinu. "
            "Ujednačava ten, posvetljuje tamne fleke i daje koži zdrav sjaj. Pakovan u tamno staklo "
            "koje ga štiti od svetlosti."
        ),
        attributes={
            "Tip kože": "Sve vrste kože, posebno umorna koža neujednačenog tena",
            "Ključni sastojci": "Vitamin C 15%, vitamin E, ferulinska kiselina",
            "Upotreba": "Ujutru 3–4 kapi na čistu kožu, pre kreme. Obavezno nastavite zaštitom od sunca.",
        },
        variants=[single("VC-30", "3490.00", 18, compare_at_price="4190.00")],
        images=[
            ("pexels-8101530", pexels(8101530), "Polina Tankilevitch",
             "Bočica od tamnog stakla pored teglice sa bambusovim poklopcem"),
            ("pexels-8101521", pexels(8101521), "Polina Tankilevitch",
             "Bočice seruma i teglice na beloj tkanini"),
        ],
    ),
    dict(
        name="Serum sa niacinamidom 10%",
        slug="serum-sa-niacinamidom",
        category="serumi-i-ulja",
        description=(
            "Niacinamid i cink za kožu koja se brzo masti. Smiruje crvenilo, sužava izgled pora i "
            "uravnotežuje sjaj, a pritom ne isušuje. Dobar izbor za svakodnevnu upotrebu, ujutru i uveče."
        ),
        attributes={
            "Tip kože": "Masna, mešovita i koža sklona nepravilnostima",
            "Ključni sastojci": "Niacinamid 10%, cink PCA 1%",
            "Upotreba": "Nanesite nekoliko kapi na čistu kožu ujutru i/ili uveče, pre kreme.",
        },
        variants=[single("NI-30", "2490.00", 30)],
        images=[
            ("pexels-8101524", pexels(8101524), "Polina Tankilevitch",
             "Bočica seruma na teglici u jutarnjoj svetlosti"),
        ],
    ),
    dict(
        name="Noćni serum sa retinolom 0,3%",
        slug="nocni-serum-sa-retinolom",
        category="serumi-i-ulja",
        description=(
            "Blaga koncentracija retinola za one koji tek počinju. Podstiče obnavljanje kože tokom "
            "noći, ublažava sitne bore i čini teksturu glađom. Skvalan i ceramidi umanjuju suvoću "
            "koja ume da prati retinol."
        ),
        attributes={
            "Tip kože": "Normalna, mešovita i zrela koža",
            "Ključni sastojci": "Retinol 0,3%, skvalan, ceramidi",
            "Upotreba": "Uveče, 2–3 puta nedeljno na početku. Tokom dana koristite zaštitu od sunca.",
        },
        variants=[single("RT-30", "3890.00", 3)],  # low stock on purpose
        images=[
            ("pexels-8101534", pexels(8101534), "Polina Tankilevitch",
             "Bočica seruma boje bobice sa kapaljkom na teglici"),
            ("pexels-8101529", pexels(8101529), "Polina Tankilevitch",
             "Kapaljka sa serumom na bočici iznad dve teglice"),
        ],
    ),
    dict(
        name="Peptidni serum za čvrstinu",
        slug="peptidni-serum",
        category="serumi-i-ulja",
        description=(
            "Kompleks peptida i hijaluronske kiseline koji pomaže koži da izgleda čvršće i "
            "elastičnije. Svilenkasta tekstura, bez mirisa, nežan i za osetljivu kožu."
        ),
        attributes={
            "Tip kože": "Sve vrste kože, posebno zrela koža",
            "Ključni sastojci": "Matriksil peptidi, hijaluronska kiselina, glicerin",
            "Upotreba": "Ujutru i uveče, posle čišćenja, a pre kreme.",
        },
        variants=[single("PP-30", "3990.00", 14)],
        images=[
            ("pexels-8101532", pexels(8101532), "Polina Tankilevitch",
             "Bočice seruma i teglice sa bambusovim poklopcem u senci lišća"),
        ],
    ),
    dict(
        name="Ulje za lice od šipka",
        slug="ulje-za-lice-od-sipka",
        category="serumi-i-ulja",
        description=(
            "Hladno ceđeno ulje semenki šipka, prirodno bogato vitaminom A i masnim kiselinama. "
            "Hrani suvu kožu, vraća joj mekoću i ujednačava ten. Nekoliko kapi je dovoljno."
        ),
        attributes={
            "Tip kože": "Suva i zrela koža",
            "Ključni sastojci": "Organsko ulje šipka 100%",
            "Upotreba": "Uveče 2–3 kapi zagrejte među dlanovima i utisnite u kožu, kao poslednji korak.",
        },
        variants=[single("US-30", "2890.00", 16)],
        images=[
            ("pexels-8101531", pexels(8101531), "Polina Tankilevitch",
             "Bočica crvenkastog ulja pored teglica i sapuna"),
        ],
    ),
    dict(
        name="Hidratantna esencija",
        slug="hidratantna-esencija",
        category="serumi-i-ulja",
        description=(
            "Vodenasta esencija koja priprema kožu za serum i kremu. Odmah osvežava, vraća vlagu i "
            "pomaže da sledeći koraci nege bolje deluju."
        ),
        attributes={
            "Tip kože": "Sve vrste kože",
            "Ključni sastojci": "Fermentisani ekstrakt pirinča, beta-glukan, pantenol",
            "Upotreba": "Posle čišćenja utapkajte nekoliko kapi dlanovima u kožu.",
        },
        variants=[single("HE-100", "2290.00", 20)],
        images=[
            ("pexels-8101150", pexels(8101150), "Polina Tankilevitch",
             "Bočica esencije na teglicama, na ružičastoj tkanini"),
        ],
    ),
    dict(
        name="Nežni gel za umivanje",
        slug="nezni-gel-za-umivanje",
        category="ciscenje",
        description=(
            "Blagi gel koji uklanja nečistoće i višak sebuma, a ne narušava zaštitnu barijeru kože. "
            "Bez sulfata, sa pH vrednošću prilagođenom koži. Posle umivanja koža je čista, ali ne zateže."
        ),
        attributes={
            "Tip kože": "Sve vrste kože, uključujući osetljivu",
            "Ključni sastojci": "Blagi surfaktanti iz kokosa, alantoin, ekstrakt kamilice",
            "Upotreba": "Ujutru i uveče umasirajte u vlažnu kožu, pa isperite mlakom vodom.",
        },
        variants=[volume("GU-150", 150, "1490.00", 40), volume("GU-300", 300, "2390.00", 22)],
        images=[
            ("IuFv48CsWxk", unsplash("photo-1707539159841-40a0db23ddc6"), "George Dagerotip",
             "Gel za umivanje u bočici sa pumpicom na terakota pozadini"),
        ],
    ),
    dict(
        name="Balzam za skidanje šminke",
        slug="balzam-za-skidanje-sminke",
        category="ciscenje",
        description=(
            "Čvrst balzam koji se u dodiru sa kožom topi u ulje i lako skida šminku, i onu vodootpornu. "
            "Sa vodom prelazi u mleko i ispira se bez masnog traga. Idealan prvi korak večernjeg čišćenja."
        ),
        attributes={
            "Tip kože": "Sve vrste kože",
            "Ključni sastojci": "Ulje jojobe, ulje semenki suncokreta, vitamin E",
            "Upotreba": "Umasirajte u suvu kožu, dodajte malo vode, pa isperite. Nastavite gelom za umivanje.",
        },
        variants=[single("BS-100", "2190.00", 15)],
        images=[
            ("pexels-8101522", pexels(8101522), "Polina Tankilevitch",
             "Teglice sa bambusovim poklopcem i bočica, odozgo"),
        ],
    ),
    dict(
        name="Lagani dnevni fluid",
        slug="lagani-dnevni-fluid",
        category="kreme",
        description=(
            "Lagana dnevna hidratacija u obliku fluida. Upija se za nekoliko sekundi, ostavlja mat "
            "završnicu i odlična je podloga za šminku."
        ),
        attributes={
            "Tip kože": "Normalna, mešovita i masna koža",
            "Ključni sastojci": "Skvalan, niacinamid, hijaluronska kiselina",
            "Upotreba": "Ujutru na čistu kožu, posle seruma.",
        },
        variants=[single("DF-50", "2990.00", 20)],
        images=[
            ("pexels-8101525", pexels(8101525), "Polina Tankilevitch",
             "Bočica fluida na teglici, na svetlom stolnjaku"),
        ],
    ),
    dict(
        name="Noćna krema sa ceramidima",
        slug="nocna-krema-sa-ceramidima",
        category="kreme",
        description=(
            "Bogata, a ne teška noćna krema koja obnavlja zaštitnu barijeru kože dok spavate. "
            "Ujutru je koža mekša, smirenija i vidno odmornija."
        ),
        attributes={
            "Tip kože": "Normalna, suva i osetljiva koža",
            "Ključni sastojci": "Ceramidi, šea puter, holesterol, pantenol",
            "Upotreba": "Uveče nanesite na lice i vrat kao poslednji korak nege.",
        },
        variants=[single("NK-50", "3490.00", 17)],
        images=[
            ("pexels-8101587", pexels(8101587), "Polina Tankilevitch",
             "Teglica kreme pored grančice masline u vazi"),
        ],
    ),
    dict(
        name="Krema za predeo oko očiju",
        slug="krema-za-oci",
        category="kreme",
        description=(
            "Nežna krema za tanku kožu oko očiju. Kofein ublažava podočnjake, a peptidi i "
            "hijaluronska kiselina zaglađuju sitne linije."
        ),
        attributes={
            "Tip kože": "Sve vrste kože",
            "Ključni sastojci": "Kofein, peptidi, hijaluronska kiselina",
            "Upotreba": "Ujutru i uveče domalim prstom utapkajte malu količinu oko očiju.",
        },
        variants=[single("KO-15", "2690.00", 0)],  # sold out on purpose
        images=[
            ("pexels-8101596", pexels(8101596), "Polina Tankilevitch",
             "Mala teglica kreme pored grančice masline"),
        ],
    ),
    dict(
        name="Hidratantna maska za spavanje",
        slug="maska-za-spavanje",
        category="maske",
        description=(
            "Kremasti gel koji se nanosi pre spavanja i radi celu noć. Ujutru je koža puna vlage, "
            "glatka i blistava, kao posle dobrog sna."
        ),
        attributes={
            "Tip kože": "Sve vrste kože, posebno suva i dehidrirana",
            "Ključni sastojci": "Hijaluronska kiselina, ekstrakt lubenice, pantenol",
            "Upotreba": "2–3 puta nedeljno uveče nanesite tanak sloj umesto kreme. Ujutru isperite.",
        },
        variants=[single("MS-75", "2590.00", 12)],
        images=[
            ("pexels-8101674", pexels(8101674), "Polina Tankilevitch",
             "Teglice maske i bočica na beloj i ružičastoj tkanini"),
        ],
    ),
    dict(
        name="Glinena maska sa kaolinom",
        slug="glinena-maska",
        category="maske",
        description=(
            "Maska od kaolina i zelene gline koja upija višak sebuma i dubinski čisti pore, "
            "a ne isušuje kožu. Posle deset minuta koža je sveža, mat i ujednačena."
        ),
        attributes={
            "Tip kože": "Masna i mešovita koža",
            "Ključni sastojci": "Kaolin, zelena glina, ekstrakt čajnog drveta",
            "Upotreba": "1–2 puta nedeljno nanesite na čistu kožu, ostavite 10 minuta i isperite.",
        },
        variants=[single("GM-75", "1990.00", 25)],
        images=[
            ("pexels-8101669", pexels(8101669), "Polina Tankilevitch",
             "Teglice sa bambusovim poklopcem na ružičastoj tkanini"),
        ],
    ),
    dict(
        name="Krema za ruke sa šea puterom",
        slug="krema-za-ruke",
        category="nega-tela",
        description=(
            "Hranljiva krema za ruke koja se brzo upija i ne ostavlja masan trag. Šea puter i "
            "glicerin čuvaju ruke mekim i kad su često u vodi."
        ),
        attributes={
            "Tip kože": "Suva koža ruku",
            "Ključni sastojci": "Šea puter, glicerin, alantoin",
            "Upotreba": "Nanesite koliko god puta je potrebno tokom dana.",
        },
        variants=[single("KR-50", "990.00", 60)],
        images=[
            ("pexels-8101510", pexels(8101510), "Polina Tankilevitch",
             "Teglica kreme za ruke u sunčevoj svetlosti"),
        ],
    ),
    dict(
        name="Losion za telo",
        slug="losion-za-telo",
        category="nega-tela",
        description=(
            "Lagan losion za svakodnevnu negu celog tela. Neguje i omekšava kožu, brzo se upija "
            "i ostavlja diskretan, topao miris."
        ),
        attributes={
            "Tip kože": "Sve vrste kože",
            "Ključni sastojci": "Šea puter, ulje slatkog badema, vitamin E",
            "Upotreba": "Posle tuširanja nanesite na čistu kožu kružnim pokretima.",
        },
        variants=[volume("LT-250", 250, "1890.00", 30), volume("LT-500", 500, "2990.00", 10)],
        images=[
            ("LtGwgq7r_mc", unsplash("photo-1597931752949-98c74b5b159f"), "Sincerely Media",
             "Bela bočica losiona sa pumpicom na lanenoj tkanini"),
        ],
    ),
    dict(
        name="Suvo ulje za telo",
        slug="suvo-ulje-za-telo",
        category="nega-tela",
        description=(
            "Ulje u spreju koje se upija gotovo trenutno i ostavlja kožu satenski mekom, bez masnog "
            "traga. Može i na kosu, za sjaj krajeva."
        ),
        attributes={
            "Tip kože": "Sve vrste kože",
            "Ključni sastojci": "Ulje kamelije, skvalan, ulje jojobe",
            "Upotreba": "Raspršite po vlažnoj ili suvoj koži i umasirajte.",
        },
        variants=[single("SU-100", "2790.00", 14)],
        images=[
            ("pexels-8101673", pexels(8101673), "Polina Tankilevitch",
             "Bočice ulja i teglice na tkanini, sa suvom travom"),
        ],
    ),
    dict(
        name="Set Jutarnji ritual",
        slug="set-jutarnji-ritual",
        category="setovi",
        description=(
            "Sve što vam treba za jutro: Nežni gel za umivanje (150 ml), Serum sa vitaminom C 15% "
            "i Lagani dnevni fluid. U setu jeftinije nego pojedinačno."
        ),
        attributes={"Sadržaj": "Gel za umivanje 150 ml, serum sa vitaminom C 30 ml, dnevni fluid 50 ml"},
        variants=[single("SET-JR", "6990.00", 8, compare_at_price="7970.00")],
        images=[
            ("pexels-8101147", pexels(8101147), "Polina Tankilevitch",
             "Bočice, teglice i malo ogledalo na lanenom stolnjaku"),
        ],
    ),
    dict(
        name="Set Večernji ritual",
        slug="set-vecernji-ritual",
        category="setovi",
        description=(
            "Tri koraka za veče: Balzam za skidanje šminke, Noćni serum sa retinolom 0,3% i Noćna "
            "krema sa ceramidima. U setu jeftinije nego pojedinačno."
        ),
        attributes={"Sadržaj": "Balzam za skidanje šminke 100 ml, retinol serum 30 ml, noćna krema 50 ml"},
        variants=[single("SET-VR", "8490.00", 6, compare_at_price="9570.00")],
        images=[
            ("pexels-8101672", pexels(8101672), "Polina Tankilevitch",
             "Tri bočice seruma i grančica masline na ružičastoj tkanini"),
        ],
    ),
    dict(
        name="Fluid sa zaštitom SPF 50",
        slug="fluid-spf-50",
        category="kreme",
        status="draft",  # coming soon: must never appear in the shop
        description="Lagana dnevna zaštita od sunca, bez belog traga. Uskoro u ponudi.",
        attributes={"Tip kože": "Sve vrste kože"},
        variants=[single("SPF-50", "2790.00", 0)],
        images=[
            ("iRmS3Q5Qvbg", unsplash("photo-1638609927043-3eed02fdd24b"), "Birgith Roosipuu",
             "Bela tuba pored pampas trave na svetloj pozadini"),
        ],
    ),
]
