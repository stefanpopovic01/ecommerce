"""
Collections: hand-picked groups of products.

Public:  GET /api/collections/, GET /api/collections/{slug}/, GET /api/products/?collection={slug}
Staff:   /api/staff/collections/ (CRUD), GET/POST /api/staff/collections/{id}/products/
"""
from decimal import Decimal

import pytest
from django.contrib.auth.models import Permission
from rest_framework.test import APIClient

from catalog.models import Collection, CollectionProduct, Product, ProductImage
from catalog.services import create_product

pytestmark = pytest.mark.django_db

ACTIVE = Product.Status.ACTIVE
STAFF_URL = "/api/staff/collections/"


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def staff_with(make_user, client_for):
    counter = iter(range(1000))

    def _make(*codenames):
        user = make_user(email=f"staff{next(counter)}@example.com", is_staff=True)
        user.user_permissions.set(
            Permission.objects.filter(content_type__app_label="catalog", codename__in=codenames)
        )
        return client_for(user)
    return _make


@pytest.fixture
def manager(staff_with):
    return staff_with("view_collection", "add_collection", "change_collection", "delete_collection")


def product(slug, price="1000.00", stock=5, status=ACTIVE):
    return create_product(name=slug.title(), slug=slug, status=status,
                          variants=[{"sku": slug.upper(), "price": Decimal(price), "stock": stock}])


@pytest.fixture
def summer():
    """Summer collection: haljina, sesir, majica, in that order. Plus a draft inside it."""
    collection = Collection.objects.create(name="Letnja kolekcija", slug="letnja", description="Leto 2027.")
    items = [product("majica", "1990.00"), product("haljina", "3990.00"), product("sesir", "990.00"),
             product("skriveno", status=Product.Status.DRAFT)]
    for position, p in enumerate([items[1], items[2], items[0], items[3]]):
        CollectionProduct.objects.create(collection=collection, product=p, sort_order=position)
    product("van-kolekcije")
    return collection


def slugs(response):
    return [p["slug"] for p in response.data["results"]]


# --- Public -----------------------------------------------------------------

def test_public_list_shows_only_active_collections(client, summer):
    Collection.objects.create(name="Zimska", slug="zimska", is_active=False)
    response = client.get("/api/collections/")
    assert response.status_code == 200
    assert [c["slug"] for c in response.data] == ["letnja"]


def test_home_filter_shows_only_flagged_active_collections(client, summer):
    Collection.objects.create(name="Pokloni", slug="pokloni", show_on_home=True, sort_order=2)
    Collection.objects.create(name="Najprodavanije", slug="najprodavanije", show_on_home=True, sort_order=1)
    Collection.objects.create(name="Zimska", slug="zimska", show_on_home=True, is_active=False)

    response = client.get("/api/collections/", {"show_on_home": "true"})

    # letnja isn't flagged, zimska is hidden; the rest come in the shop's own order.
    assert [c["slug"] for c in response.data] == ["najprodavanije", "pokloni"]


def test_list_without_home_filter_is_unchanged(client, summer):
    Collection.objects.create(name="Pokloni", slug="pokloni", show_on_home=True)
    assert {c["slug"] for c in client.get("/api/collections/").data} == {"letnja", "pokloni"}


def test_new_collection_is_not_on_home_by_default(summer):
    assert summer.show_on_home is False


def test_public_detail(client, summer):
    response = client.get("/api/collections/letnja/")
    assert response.status_code == 200
    assert response.data["description"] == "Leto 2027."


def test_inactive_collection_detail_is_404(client, summer):
    summer.is_active = False
    summer.save()
    assert client.get("/api/collections/letnja/").status_code == 404


def test_products_in_collection_keep_staff_order(client, summer):
    response = client.get("/api/products/?collection=letnja")
    assert response.status_code == 200
    assert slugs(response) == ["haljina", "sesir", "majica"]     # draft hidden, order preserved


def test_collection_filter_can_still_be_sorted_by_price(client, summer):
    assert slugs(client.get("/api/products/?collection=letnja&ordering=min_price")) == ["sesir", "majica", "haljina"]


def test_collection_filter_combines_with_other_filters(client, summer):
    Product.objects.get(slug="sesir").variants.update(is_active=True)
    from catalog.inventory import adjust_stock
    adjust_stock(Product.objects.get(slug="sesir").variants.get(), 0)
    assert slugs(client.get("/api/products/?collection=letnja&in_stock=true")) == ["haljina", "majica"]


def test_inactive_or_unknown_collection_returns_no_products(client, summer):
    assert client.get("/api/products/?collection=nepostoji").data["count"] == 0
    summer.is_active = False
    summer.save()
    assert client.get("/api/products/?collection=letnja").data["count"] == 0


def test_product_in_two_collections_is_not_duplicated_or_inflated(client, summer):
    other = Collection.objects.create(name="Akcija", slug="akcija")
    CollectionProduct.objects.create(collection=other, product=Product.objects.get(slug="majica"))
    results = client.get("/api/products/?collection=letnja").data["results"]
    majica = [p for p in results if p["slug"] == "majica"]
    assert len(majica) == 1
    assert majica[0]["in_stock"] is True


def test_collection_page_query_count(client, summer, django_assert_num_queries):
    with django_assert_num_queries(3):   # count, products, images: same as without the filter
        client.get("/api/products/?collection=letnja")


def test_sitemap_includes_active_collections(client, summer):
    Collection.objects.create(name="Zimska", slug="zimska", is_active=False)
    assert [c["slug"] for c in client.get("/api/sitemap/").data["collections"]] == ["letnja"]


# --- Staff ------------------------------------------------------------------

def test_staff_permissions(client_for, customer, staff_with, summer):
    assert client_for(customer).get(STAFF_URL).status_code == 403
    viewer = staff_with("view_collection")
    assert viewer.get(STAFF_URL).status_code == 200
    assert viewer.get(f"{STAFF_URL}{summer.pk}/products/").status_code == 200
    assert viewer.post(STAFF_URL, {"name": "X", "slug": "x"}, format="json").status_code == 403
    assert viewer.post(f"{STAFF_URL}{summer.pk}/products/", {"product_ids": []}, format="json").status_code == 403


def test_staff_list_includes_inactive_with_product_count(manager, summer):
    Collection.objects.create(name="Zimska", slug="zimska", is_active=False)
    data = {c["slug"]: c for c in manager.get(STAFF_URL).data}
    assert set(data) == {"letnja", "zimska"}
    assert data["letnja"]["product_count"] == 4


def test_staff_create_edit_delete(manager):
    response = manager.post(STAFF_URL, {"name": "Pokloni", "slug": "pokloni"}, format="json")
    assert response.status_code == 201
    assert response.data["product_count"] == 0
    cid = response.data["id"]
    assert manager.patch(f"{STAFF_URL}{cid}/", {"show_on_home": True}, format="json").data["show_on_home"] is True
    assert manager.patch(f"{STAFF_URL}{cid}/", {"is_active": False}, format="json").status_code == 200
    assert manager.delete(f"{STAFF_URL}{cid}/").status_code == 204


def test_deleting_collection_keeps_its_products(manager, summer):
    assert manager.delete(f"{STAFF_URL}{summer.pk}/").status_code == 204
    assert Product.objects.filter(slug="haljina").exists()


def test_set_products_replaces_list_in_given_order(manager, summer):
    new = product("torba")
    ids = [str(new.pk), str(Product.objects.get(slug="majica").pk)]

    response = manager.post(f"{STAFF_URL}{summer.pk}/products/", {"product_ids": ids}, format="json")

    assert response.status_code == 200
    assert [i["product"]["slug"] for i in response.data] == ["torba", "majica"]
    assert slugs(APIClient().get("/api/products/?collection=letnja")) == ["torba", "majica"]


def test_set_products_to_empty(manager, summer):
    assert manager.post(f"{STAFF_URL}{summer.pk}/products/", {"product_ids": []}, format="json").status_code == 200
    assert summer.items.count() == 0


def test_set_products_rejects_unknown_and_duplicates(manager, summer):
    majica = str(Product.objects.get(slug="majica").pk)
    unknown = "00000000-0000-0000-0000-000000000000"
    url = f"{STAFF_URL}{summer.pk}/products/"
    assert manager.post(url, {"product_ids": [majica, unknown]}, format="json").status_code == 400
    assert manager.post(url, {"product_ids": [majica, majica]}, format="json").status_code == 400
    assert summer.items.count() == 4          # unchanged after a failed request


def test_change_permission_without_add_can_set_products(staff_with, summer):
    client = staff_with("view_collection", "change_collection")
    majica = str(Product.objects.get(slug="majica").pk)
    assert client.post(f"{STAFF_URL}{summer.pk}/products/", {"product_ids": [majica]},
                       format="json").status_code == 200

def test_staff_products_show_status_and_main_photo(manager, summer):
    haljina = Product.objects.get(slug="haljina")
    ProductImage.objects.create(product=haljina, image="products/haljina-2", sort_order=1)
    ProductImage.objects.create(product=haljina, image="products/haljina-1", sort_order=0)

    data = {i["product"]["slug"]: i["product"] for i in manager.get(f"{STAFF_URL}{summer.pk}/products/").data}

    assert data["haljina"]["image"] == "products/haljina-1"     # the first by position
    assert data["sesir"]["image"] is None
    assert data["haljina"]["status"] == "active"
    assert data["skriveno"]["status"] == "draft"                # the panel marks it: the shop won't show it


def test_staff_products_query_count(manager, summer, django_assert_num_queries):
    # Three more products in the collection: the count must not grow with them.
    for position, slug in enumerate(["torba", "kais", "sal"], start=10):
        CollectionProduct.objects.create(collection=summer, product=product(slug), sort_order=position)
    for p in Product.objects.all():
        ProductImage.objects.create(product=p, image=f"products/{p.slug}", sort_order=0)
    # Login and permission checks, the collection, the items with their products, the photos.
    with django_assert_num_queries(6):
        manager.get(f"{STAFF_URL}{summer.pk}/products/")


# --- Staff: order -----------------------------------------------------------

REORDER = f"{STAFF_URL}reorder/"


@pytest.fixture
def three():
    return [Collection.objects.create(name=name, slug=name.lower(), sort_order=0) for name in ["A", "B", "C"]]


def test_reorder_needs_change_permission(staff_with, three):
    viewer = staff_with("view_collection", "add_collection")
    body = {"collection_ids": [str(c.pk) for c in three]}
    assert viewer.post(REORDER, body, format="json").status_code == 403


def test_reorder_renumbers_even_equal_numbers(manager, three):
    a, b, c = three
    response = manager.post(REORDER, {"collection_ids": [str(c.pk), str(a.pk), str(b.pk)]}, format="json")
    assert response.status_code == 200
    assert [item["name"] for item in response.data] == ["C", "A", "B"]
    for collection in three:
        collection.refresh_from_db()
    assert [a.sort_order, b.sort_order, c.sort_order] == [1, 2, 0]


def test_reorder_must_send_every_collection_once(manager, three):
    a, b, c = three
    assert manager.post(REORDER, {"collection_ids": [str(a.pk), str(b.pk)]}, format="json").status_code == 400
    duplicate = {"collection_ids": [str(a.pk), str(b.pk), str(c.pk), str(a.pk)]}
    assert manager.post(REORDER, duplicate, format="json").status_code == 400
    assert set(Collection.objects.values_list("sort_order", flat=True)) == {0}   # nothing changed
