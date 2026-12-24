"""
Staff product management: /api/staff/products/
"""
from decimal import Decimal

import pytest
from django.contrib.auth.models import Permission

from catalog.inventory import reserve_stock
from catalog.models import Category, Inventory, Product, StockMovement
from catalog.services import create_product

pytestmark = pytest.mark.django_db

URL = "/api/staff/products/"
DRAFT, ACTIVE, ARCHIVED = Product.Status.DRAFT, Product.Status.ACTIVE, Product.Status.ARCHIVED


def detail(product):
    return f"{URL}{product.pk}/"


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
    # Also allowed to change stock, like an administrator: new_product() has starting stock.
    return staff_with("view_product", "add_product", "change_product", "change_inventory")


@pytest.fixture
def shop():
    shirts = Category.objects.create(name="Majice", slug="majice")
    majica = create_product(
        name="Basic majica", slug="basic-majica", category=shirts, status=ACTIVE,
        variants=[
            {"sku": "BM-S", "price": Decimal("1990.00"), "stock": 5},
            {"sku": "BM-M", "price": Decimal("1990.00"), "stock": 3},
            {"sku": "BM-L", "price": Decimal("2190.00"), "stock": 0},
        ],
    )
    draft = create_product(name="Nova kapa", slug="nova-kapa", status=DRAFT,
                           variants=[{"sku": "KAPA-1", "price": Decimal("990.00")}])
    archived = create_product(name="Stara torba", slug="stara-torba", status=ARCHIVED,
                              variants=[{"sku": "TORBA-OLD", "price": Decimal("1290.00"), "stock": 2}])
    return {"shirts": shirts, "majica": majica, "draft": draft, "archived": archived}


def names(response):
    return {p["name"] for p in response.data["results"]}


def new_product(**overrides):
    data = {
        "name": "Duks", "slug": "duks", "status": "draft",
        "variants": [
            {"sku": "DUKS-M", "price": "4490.00", "attributes": {"size": "M"}, "stock": 10},
            {"sku": "DUKS-L", "price": "4490.00", "attributes": {"size": "L"}},
        ],
    }
    data.update(overrides)
    return data


# --- Permissions ------------------------------------------------------------

def test_customer_is_refused(client_for, customer, shop):
    assert client_for(customer).get(URL).status_code == 403


def test_view_only_staff_cannot_create_or_edit(staff_with, shop):
    client = staff_with("view_product")
    assert client.get(URL).status_code == 200
    assert client.post(URL, new_product(), format="json").status_code == 403
    assert client.patch(detail(shop["draft"]), {"name": "X"}, format="json").status_code == 403


def test_delete_is_not_allowed_even_with_delete_permission(staff_with, shop):
    client = staff_with("view_product", "change_product", "delete_product")
    assert client.delete(detail(shop["draft"])).status_code == 405
    assert Product.objects.filter(pk=shop["draft"].pk).exists()


# --- List -----------------------------------------------------------------

def test_list_includes_every_status_with_stock_numbers(manager, shop):
    response = manager.get(URL)

    assert response.status_code == 200
    assert names(response) == {"Basic majica", "Nova kapa", "Stara torba"}
    majica = next(p for p in response.data["results"] if p["slug"] == "basic-majica")
    assert majica["variant_count"] == 3
    assert majica["available_stock"] == 8
    assert (majica["min_price"], majica["max_price"]) == ("1990.00", "2190.00")
    assert majica["category"]["name"] == "Majice"


def test_list_available_stock_subtracts_reservations(manager, shop):
    reserve_stock({shop["majica"].variants.get(sku="BM-S").id: 4})
    majica = next(p for p in manager.get(URL).data["results"] if p["slug"] == "basic-majica")
    assert majica["available_stock"] == 4


@pytest.mark.parametrize("query, expected", [
    ("status=draft", {"Nova kapa"}),
    ("status=archived", {"Stara torba"}),
    ("search=majica", {"Basic majica"}),           # by name
    ("search=bm-l", {"Basic majica"}),             # by SKU, case-insensitive
    ("search=kapa-1", {"Nova kapa"}),
    ("in_stock=true", {"Basic majica", "Stara torba"}),
    ("in_stock=false", {"Nova kapa"}),
])
def test_list_filters(manager, shop, query, expected):
    assert names(manager.get(f"{URL}?{query}")) == expected


def test_list_filter_by_category_id(manager, shop):
    assert names(manager.get(f"{URL}?category={shop['shirts'].pk}")) == {"Basic majica"}


def test_sku_search_does_not_multiply_stock(manager, shop):
    """Every variant matches 'BM-': the product must still appear once, with correct totals."""
    results = manager.get(f"{URL}?search=BM-").data["results"]
    assert len(results) == 1
    assert results[0]["available_stock"] == 8
    assert results[0]["variant_count"] == 3


def test_list_query_count(manager, shop, django_assert_num_queries):
    # 3 fixed staff-request queries + count + products + first images
    with django_assert_num_queries(6):
        manager.get(URL)


# --- Detail ---------------------------------------------------------------

def test_detail_shows_all_variants_with_stock(manager, shop):
    shop["majica"].variants.filter(sku="BM-L").update(is_active=False)
    reserve_stock({shop["majica"].variants.get(sku="BM-S").id: 2})

    response = manager.get(detail(shop["majica"]))

    assert response.status_code == 200
    variants = {v["sku"]: v for v in response.data["variants"]}
    assert set(variants) == {"BM-S", "BM-M", "BM-L"}            # inactive included
    assert variants["BM-L"]["is_active"] is False
    s = variants["BM-S"]
    assert (s["quantity"], s["reserved_quantity"], s["available"]) == (5, 2, 3)


def test_detail_of_draft_works_for_staff(manager, shop):
    assert manager.get(detail(shop["draft"])).status_code == 200


def test_detail_query_count(manager, shop, django_assert_num_queries):
    # 3 fixed + product with category + variants with inventory + images
    with django_assert_num_queries(6):
        manager.get(detail(shop["majica"]))


# --- Create ---------------------------------------------------------------

def test_create_product_with_variants_inventory_and_stock_history(manager, shop):
    response = manager.post(URL, new_product(category=str(shop["shirts"].pk)), format="json")

    assert response.status_code == 201, response.data
    assert response.data["slug"] == "duks"
    variants = {v["sku"]: v for v in response.data["variants"]}
    assert variants["DUKS-M"]["quantity"] == 10
    assert variants["DUKS-L"]["quantity"] == 0

    product = Product.objects.get(slug="duks")
    assert product.category == shop["shirts"]
    assert Inventory.objects.filter(variant__product=product).count() == 2
    movement = StockMovement.objects.get(variant__sku="DUKS-M")
    assert movement.note == "Početno stanje"
    assert movement.created_by is not None                 # the staff member who created it


def test_catalog_only_staff_cannot_create_with_starting_stock(staff_with, shop):
    client = staff_with("view_product", "add_product", "change_product")
    response = client.post(URL, new_product(), format="json")      # DUKS-M has 10
    assert response.status_code == 400
    # On the variant that has stock (by its position); the other one has no error.
    assert response.data["variants"].keys() == {0}
    assert set(response.data["variants"][0]) == {"stock"}
    assert not Product.objects.filter(slug="duks").exists()


def test_catalog_only_staff_can_create_without_stock(staff_with, shop):
    client = staff_with("view_product", "add_product", "change_product")
    variants = [{"sku": "DUKS-M", "price": "4490.00"}, {"sku": "DUKS-L", "price": "4490.00", "stock": 0}]
    response = client.post(URL, new_product(variants=variants), format="json")
    assert response.status_code == 201
    assert {v["quantity"] for v in response.data["variants"]} == {0}
    assert not StockMovement.objects.filter(variant__product__slug="duks").exists()


def test_create_with_seo_fields(manager, shop):
    response = manager.post(URL, new_product(meta_title="Duks | Shop", meta_description="Topao duks."),
                            format="json")
    assert response.status_code == 201
    assert Product.objects.get(slug="duks").meta_title == "Duks | Shop"


def test_create_requires_at_least_one_variant(manager, shop):
    response = manager.post(URL, new_product(variants=[]), format="json")
    assert response.status_code == 400
    assert "variants" in response.data


def test_create_rejects_duplicate_sku_in_request(manager, shop):
    variants = [{"sku": "X-1", "price": "100.00"}, {"sku": "X-1", "price": "100.00"}]
    response = manager.post(URL, new_product(variants=variants), format="json")
    assert response.status_code == 400
    assert response.data["variants"].keys() == {1}             # the first one is fine
    assert set(response.data["variants"][1]) == {"sku"}        # the repeat is marked


def test_create_rejects_sku_used_by_another_product(manager, shop):
    variants = [{"sku": "NEW-1", "price": "100.00"}, {"sku": "BM-S", "price": "100.00"}]
    response = manager.post(URL, new_product(variants=variants), format="json")
    assert response.status_code == 400
    assert response.data["variants"].keys() == {1}
    assert "already used" in str(response.data["variants"][1]["sku"])
    assert not Product.objects.filter(slug="duks").exists()


def test_create_reports_a_variants_own_field_errors_on_that_variant(manager, shop):
    variants = [{"sku": "X-1", "price": "100.00"}, {"sku": "X-2", "price": "100.00", "compare_at_price": "90.00"}]
    response = manager.post(URL, new_product(variants=variants), format="json")
    assert response.status_code == 400
    # DRF's own shape, which ours follows: only the variant with the error, by position.
    assert response.data["variants"].keys() == {1}
    assert set(response.data["variants"][1]) == {"compare_at_price"}


def test_create_rejects_duplicate_slug(manager, shop):
    response = manager.post(URL, new_product(slug="basic-majica"), format="json")
    assert response.status_code == 400
    assert "slug" in response.data


def test_create_rejects_compare_price_not_higher(manager, shop):
    variants = [{"sku": "X-1", "price": "1000.00", "compare_at_price": "900.00"}]
    assert manager.post(URL, new_product(variants=variants), format="json").status_code == 400


def test_create_rejects_negative_price_and_stock(manager, shop):
    assert manager.post(URL, new_product(variants=[{"sku": "X-1", "price": "-1.00"}]),
                        format="json").status_code == 400
    assert manager.post(URL, new_product(variants=[{"sku": "X-1", "price": "1.00", "stock": -5}]),
                        format="json").status_code == 400


def test_create_active_needs_an_active_variant(manager, shop):
    variants = [{"sku": "X-1", "price": "100.00", "is_active": False}]
    response = manager.post(URL, new_product(status="active", variants=variants), format="json")
    assert response.status_code == 400
    assert "status" in response.data


def test_create_active_product_appears_in_public_shop(manager, client, shop):
    manager.post(URL, new_product(status="active"), format="json")
    assert client.get("/api/products/duks/").status_code == 200


# --- Update, publish, archive -----------------------------------------------

def test_edit_product_fields(manager, shop):
    response = manager.patch(detail(shop["draft"]), {"name": "Zimska kapa", "description": "Topla."},
                             format="json")
    assert response.status_code == 200
    assert response.data["name"] == "Zimska kapa"
    assert len(response.data["variants"]) == 1            # full detail comes back


def test_publish_draft(manager, client, shop):
    response = manager.patch(detail(shop["draft"]), {"status": "active"}, format="json")
    assert response.status_code == 200
    assert client.get("/api/products/nova-kapa/").status_code == 200


def test_cannot_publish_without_active_variant(manager, shop):
    shop["draft"].variants.update(is_active=False)
    response = manager.patch(detail(shop["draft"]), {"status": "active"}, format="json")
    assert response.status_code == 400
    shop["draft"].refresh_from_db()
    assert shop["draft"].status == DRAFT


def test_archive_hides_from_shop(manager, client, shop):
    assert manager.patch(detail(shop["majica"]), {"status": "archived"}, format="json").status_code == 200
    assert client.get("/api/products/basic-majica/").status_code == 404


def test_patch_cannot_touch_variants_or_stock(manager, shop):
    manager.patch(detail(shop["majica"]), {"variants": [{"sku": "HACK", "price": "1.00", "stock": 999}]},
                  format="json")
    assert not Inventory.objects.filter(variant__sku="HACK").exists()
    assert shop["majica"].variants.count() == 3


@pytest.fixture
def client():
    from rest_framework.test import APIClient
    return APIClient()