"""
Public catalog endpoints: what shoppers see.

The query-count tests lock in performance: if a later change adds an N+1 query
(for example a serializer touching a relation that wasn't prefetched), they fail.
"""
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from drf_spectacular.generators import SchemaGenerator
from rest_framework.test import APIClient

from catalog.inventory import reserve_stock
from catalog.models import Category, Product, ProductImage
from catalog.services import create_product

pytestmark = pytest.mark.django_db

ACTIVE = Product.Status.ACTIVE


def variant(sku, price, stock, **extra):
    return {"sku": sku, "price": Decimal(price), "stock": stock, **extra}


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def catalog():
    """
    Muškarci                      Žene
    └── Majice                    └── Haljine
        ├── majica (1990, sale, stock)       haljina (3990–4290, low stock)
        └── duks   (4490, sold out)
    + a draft product and a product without a category
    """
    men = Category.objects.create(name="Muškarci", slug="muskarci", sort_order=0)
    shirts = Category.objects.create(name="Majice", slug="muske-majice", parent=men,
                                     description="Muške majice.")
    women = Category.objects.create(name="Žene", slug="zene", sort_order=10)
    dresses = Category.objects.create(name="Haljine", slug="haljine", parent=women)

    majica = create_product(
        name="Majica", slug="majica", category=shirts, status=ACTIVE, description="Pamučna majica",
        variants=[variant("MAJ-M", "1990.00", 10, compare_at_price=Decimal("2490.00"),
                          attributes={"size": "M"}),
                  variant("MAJ-L", "1990.00", 0, attributes={"size": "L"})],
    )
    duks = create_product(name="Duks", slug="duks", category=shirts, status=ACTIVE,
                          variants=[variant("DUK-M", "4490.00", 0)])
    haljina = create_product(name="Haljina", slug="haljina", category=dresses, status=ACTIVE,
                             variants=[variant("HAL-S", "3990.00", 2), variant("HAL-XL", "4290.00", 3)])
    create_product(name="Skrivena", slug="skrivena", category=shirts, status=Product.Status.DRAFT,
                   variants=[variant("DRF-1", "999.00", 5)])
    create_product(name="Vaučer", slug="vaucer", status=ACTIVE, variants=[variant("VAU-1", "5000.00", 50)])

    ProductImage.objects.create(product=majica, image="products/majica-2", sort_order=1)
    ProductImage.objects.create(product=majica, image="products/majica-1", sort_order=0)
    return {"majica": majica, "duks": duks, "haljina": haljina}


def slugs(response):
    return [p["slug"] for p in response.data["results"]]


# --- Category tree and detail ---------------------------------------------

def test_category_tree_is_nested_and_one_query(client, catalog, django_assert_num_queries):
    with django_assert_num_queries(1):
        response = client.get("/api/categories/")

    assert response.status_code == 200
    assert [c["name"] for c in response.data] == ["Muškarci", "Žene"]
    assert [c["slug"] for c in response.data[0]["children"]] == ["muske-majice"]


def test_category_tree_includes_each_picture_or_null(client, catalog):
    Category.objects.filter(slug="muskarci").update(image="products/muskarci")

    men = client.get("/api/categories/").data[0]

    assert men["image"] == "products/muskarci"
    assert men["children"][0]["image"] is None


def test_category_detail_with_parent(client, catalog):
    response = client.get("/api/categories/muske-majice/")

    assert response.status_code == 200
    assert response.data["description"] == "Muške majice."
    assert response.data["parent"] == {"name": "Muškarci", "slug": "muskarci"}


def test_category_detail_unknown_slug(client, catalog):
    assert client.get("/api/categories/ne-postoji/").status_code == 404


# --- Product list -----------------------------------------------------------

def test_list_hides_drafts(client, catalog):
    response = client.get("/api/products/")
    assert response.status_code == 200
    assert "skrivena" not in slugs(response)
    assert response.data["count"] == 4


def test_list_prices_stock_and_image(client, catalog):
    results = {p["slug"]: p for p in client.get("/api/products/").data["results"]}

    majica = results["majica"]
    assert (majica["min_price"], majica["max_price"]) == ("1990.00", "1990.00")
    assert majica["compare_at_price"] == "2490.00"
    assert majica["in_stock"] is True
    assert majica["image"]["public_id"] == "products/majica-1"   # sort_order 0, not created first

    assert results["duks"]["in_stock"] is False
    assert results["duks"]["compare_at_price"] is None   # not on sale
    assert (results["haljina"]["min_price"], results["haljina"]["max_price"]) == ("3990.00", "4290.00")
    assert results["vaucer"]["category"] is None


def test_list_schema_says_compare_at_price_can_be_null():
    # The frontend's types are generated from this schema: if it said "always a string",
    # TypeScript wouldn't make the shop check for products that aren't on sale.
    schema = SchemaGenerator().get_schema(request=None, public=True)
    field = schema["components"]["schemas"]["ProductList"]["properties"]["compare_at_price"]
    assert field["nullable"] is True


def test_list_reserved_stock_counts_as_unavailable(client, catalog):
    reserve_stock({catalog["haljina"].variants.get(sku="HAL-S").id: 2,
                   catalog["haljina"].variants.get(sku="HAL-XL").id: 3})
    results = {p["slug"]: p for p in client.get("/api/products/").data["results"]}
    assert results["haljina"]["in_stock"] is False


def test_list_hides_product_without_active_variants(client, catalog):
    catalog["duks"].variants.update(is_active=False)
    assert "duks" not in slugs(client.get("/api/products/"))


def test_list_never_exposes_stock_numbers(client, catalog):
    item = client.get("/api/products/").data["results"][0]
    assert "available_stock" not in item
    assert isinstance(item["in_stock"], bool)


def test_list_query_count(client, catalog, django_assert_num_queries):
    with django_assert_num_queries(3):  # count, products with annotations, images
        client.get("/api/products/")


def test_list_query_count_with_category_filter(client, catalog, django_assert_num_queries):
    with django_assert_num_queries(4):  # + one query for the category tree
        client.get("/api/products/?category=muskarci")


def test_expired_token_does_not_break_public_list(client, catalog):
    client.credentials(HTTP_AUTHORIZATION="Bearer expired.or.broken")
    assert client.get("/api/products/").status_code == 200


# --- Filters, search, ordering ---------------------------------------------

@pytest.mark.parametrize("query, expected", [
    ("category=muskarci", {"majica", "duks"}),          # includes subcategories
    ("category=muske-majice", {"majica", "duks"}),
    ("category=zene", {"haljina"}),
    ("category=ne-postoji", set()),
    ("in_stock=true", {"majica", "haljina", "vaucer"}),
    ("on_sale=true", {"majica"}),
    ("max_price=4000", {"majica", "haljina"}),          # haljina's cheapest variant fits
    ("min_price=4000", {"duks", "vaucer"}),
    ("search=majica", {"majica"}),
    ("search=PAMUČNA", {"majica"}),                     # description, case-insensitive
    ("search=pamucna", {"majica"}),                     # without č: how many type on a phone
    ("search=MAJIĆA", {"majica"}),                      # diacritics in the search are ignored too
    ("category=muskarci&in_stock=true", {"majica"}),
])
def test_filters(client, catalog, query, expected):
    response = client.get(f"/api/products/?{query}")
    assert response.status_code == 200
    assert set(slugs(response)) == expected


def test_ordering_by_price(client, catalog):
    assert slugs(client.get("/api/products/?ordering=min_price")) == ["majica", "haljina", "duks", "vaucer"]
    assert slugs(client.get("/api/products/?ordering=-min_price")) == ["vaucer", "duks", "haljina", "majica"]


def test_same_price_is_ordered_newest_first(client):
    # Six products with the same price, p1 the oldest and p6 the newest. Without a
    # tie-breaker Postgres returns them in no fixed order (it depends on the random
    # ids), so a page could repeat or skip products. With it: newest first, every time.
    for number in range(1, 7):
        product = create_product(name=f"P{number}", slug=f"p{number}", status=ACTIVE,
                                 variants=[variant(f"P-{number}", "1000.00", 1)])
        Product.objects.filter(pk=product.pk).update(created_at=timezone.now() - timedelta(days=10 - number))

    newest_first = ["p6", "p5", "p4", "p3", "p2", "p1"]
    assert slugs(client.get("/api/products/?ordering=min_price")) == newest_first
    assert slugs(client.get("/api/products/?ordering=-min_price")) == newest_first


def test_default_ordering_is_newest_first(client, catalog):
    assert slugs(client.get("/api/products/"))[0] == "vaucer"


def test_invalid_filter_value_is_400(client, catalog):
    response = client.get("/api/products/?min_price=abc")
    assert response.status_code == 400
    assert "min_price" in response.data


# --- Product detail -----------------------------------------------------------

def test_detail(client, catalog, django_assert_num_queries):
    with django_assert_num_queries(3):  # product + category + parent, images, variants + inventory
        response = client.get("/api/products/majica/")

    assert response.status_code == 200
    data = response.data
    assert data["category"] == {"name": "Majice", "slug": "muske-majice",
                                "parent": {"name": "Muškarci", "slug": "muskarci"}}
    assert [i["public_id"] for i in data["images"]] == ["products/majica-1", "products/majica-2"]
    by_sku = {v["sku"]: v for v in data["variants"]}
    assert by_sku["MAJ-M"]["in_stock"] is True
    assert by_sku["MAJ-L"]["in_stock"] is False


def test_detail_low_stock(client, catalog):
    variants = {v["sku"]: v for v in client.get("/api/products/haljina/").data["variants"]}
    assert variants["HAL-S"]["low_stock"] is True      # 2 left, threshold 5
    assert variants["HAL-XL"]["low_stock"] is True


def test_detail_hides_inactive_variants(client, catalog):
    catalog["majica"].variants.filter(sku="MAJ-L").update(is_active=False)
    skus = [v["sku"] for v in client.get("/api/products/majica/").data["variants"]]
    assert skus == ["MAJ-M"]


def test_detail_of_draft_is_404(client, catalog):
    assert client.get("/api/products/skrivena/").status_code == 404


def test_detail_unknown_slug_is_404(client, catalog):
    assert client.get("/api/products/ne-postoji/").status_code == 404


# --- Sitemap ----------------------------------------------------------------

def test_sitemap_lists_only_public_pages(client, catalog):
    response = client.get("/api/sitemap/")

    assert response.status_code == 200
    product_slugs = {p["slug"] for p in response.data["products"]}
    assert product_slugs == {"majica", "duks", "haljina", "vaucer"}   # no draft
    assert {c["slug"] for c in response.data["categories"]} == {"muskarci", "muske-majice", "zene", "haljine"}
    assert "updated_at" in response.data["products"][0]