"""
Staff stock management:
  POST /api/staff/variants/{id}/receive/        a delivery arrived
  POST /api/staff/variants/{id}/adjust/         correction after a stock count
  GET  /api/staff/variants/{id}/stock-history/  every change, newest first
  POST /api/staff/variants/{id}/threshold/      when it counts as running out
  GET  /api/staff/stock/low/                    what needs reordering
"""
from decimal import Decimal

import pytest
from django.contrib.auth.models import Permission

from catalog.inventory import reserve_stock
from catalog.models import Inventory, Product, StockMovement
from catalog.services import create_product

pytestmark = pytest.mark.django_db


def action(variant, name):
    return f"/api/staff/variants/{variant.pk}/{name}/"


LOW_STOCK_URL = "/api/staff/stock/low/"


@pytest.fixture
def staff_with(make_user, client_for):
    counter = iter(range(1000))

    def _make(*codenames):
        user = make_user(email=f"staff{next(counter)}@example.com", is_staff=True)
        user.user_permissions.set(
            Permission.objects.filter(content_type__app_label="catalog", codename__in=codenames)
        )
        client = client_for(user)
        client.user = user
        return client
    return _make


@pytest.fixture
def warehouse(staff_with):
    return staff_with("view_inventory", "change_inventory", "view_stockmovement")


@pytest.fixture
def product():
    return create_product(
        name="Majica", slug="majica", status=Product.Status.ACTIVE,
        variants=[
            {"sku": "MAJ-M", "price": Decimal("1990.00"), "stock": 20},
            {"sku": "MAJ-L", "price": Decimal("1990.00"), "stock": 3},
            {"sku": "MAJ-XL", "price": Decimal("1990.00"), "stock": 0},
        ],
    )


def variant(product, sku):
    return product.variants.get(sku=sku)


def stock(v):
    inv = Inventory.objects.get(variant=v)
    return inv.quantity, inv.reserved_quantity


# --- Permissions ------------------------------------------------------------

def test_customer_is_refused(client_for, customer, product):
    client = client_for(customer)
    v = variant(product, "MAJ-M")
    assert client.post(action(v, "receive"), {"quantity": 5}, format="json").status_code == 403
    assert client.get(action(v, "stock-history")).status_code == 403
    assert client.get(LOW_STOCK_URL).status_code == 403


def test_editing_variants_does_not_allow_changing_stock(staff_with, product):
    """change_productvariant (prices, attributes) is not change_inventory (stock)."""
    client = staff_with("view_productvariant", "change_productvariant")
    v = variant(product, "MAJ-M")
    assert client.post(action(v, "receive"), {"quantity": 5}, format="json").status_code == 403
    assert client.post(action(v, "adjust"), {"quantity": 5}, format="json").status_code == 403
    assert stock(v) == (20, 0)


def test_history_needs_its_own_permission(staff_with, product):
    client = staff_with("view_inventory", "change_inventory")
    assert client.get(action(variant(product, "MAJ-M"), "stock-history")).status_code == 403


# --- Receive ----------------------------------------------------------------

def test_receive_adds_stock_and_logs_who_and_why(warehouse, product):
    v = variant(product, "MAJ-M")
    response = warehouse.post(action(v, "receive"), {"quantity": 12, "note": "Isporuka #45"}, format="json")

    assert response.status_code == 200, response.data
    assert response.data["quantity"] == 32                 # the updated variant comes back
    assert stock(v) == (32, 0)
    movement = StockMovement.objects.filter(variant=v).first()   # newest first
    assert (movement.reason, movement.quantity_change, movement.quantity_after) == ("received", 12, 32)
    assert movement.created_by == warehouse.user
    assert movement.note == "Isporuka #45"


@pytest.mark.parametrize("bad", [0, -5, "abc"])
def test_receive_rejects_non_positive(warehouse, product, bad):
    v = variant(product, "MAJ-M")
    assert warehouse.post(action(v, "receive"), {"quantity": bad}, format="json").status_code == 400
    assert stock(v) == (20, 0)


def test_receive_unknown_variant_is_404(warehouse, product):
    url = "/api/staff/variants/00000000-0000-0000-0000-000000000000/receive/"
    assert warehouse.post(url, {"quantity": 1}, format="json").status_code == 404


# --- Adjust -----------------------------------------------------------------

def test_adjust_down_logs_the_difference(warehouse, product):
    v = variant(product, "MAJ-M")
    response = warehouse.post(action(v, "adjust"), {"quantity": 17, "note": "Popis, 3 oštećene"},
                              format="json")

    assert response.status_code == 200
    assert stock(v) == (17, 0)
    movement = StockMovement.objects.filter(variant=v, reason="correction").get()
    assert movement.quantity_change == -3
    assert movement.created_by == warehouse.user


def test_adjust_to_zero(warehouse, product):
    v = variant(product, "MAJ-L")
    assert warehouse.post(action(v, "adjust"), {"quantity": 0}, format="json").status_code == 200
    assert stock(v) == (0, 0)


def test_adjust_below_reserved_is_400_with_reason(warehouse, product):
    v = variant(product, "MAJ-M")
    reserve_stock({v.id: 5})

    response = warehouse.post(action(v, "adjust"), {"quantity": 4}, format="json")

    assert response.status_code == 400
    assert "reserved" in str(response.data["quantity"])
    assert stock(v) == (20, 5)


def test_adjust_to_same_number_logs_nothing(warehouse, product):
    v = variant(product, "MAJ-M")
    assert warehouse.post(action(v, "adjust"), {"quantity": 20}, format="json").status_code == 200
    assert not StockMovement.objects.filter(variant=v, reason="correction").exists()


def test_adjust_rejects_negative(warehouse, product):
    v = variant(product, "MAJ-M")
    assert warehouse.post(action(v, "adjust"), {"quantity": -1}, format="json").status_code == 400


# --- History ----------------------------------------------------------------

def test_history_newest_first_with_staff_email(warehouse, product):
    v = variant(product, "MAJ-M")
    warehouse.post(action(v, "receive"), {"quantity": 5}, format="json")
    warehouse.post(action(v, "adjust"), {"quantity": 24, "note": "Popis"}, format="json")

    response = warehouse.get(action(v, "stock-history"))

    assert response.status_code == 200
    rows = response.data["results"]
    assert [r["reason"] for r in rows] == ["correction", "received", "received"]
    assert rows[0]["quantity_change"] == -1
    assert rows[0]["created_by"] == warehouse.user.email
    assert rows[-1]["note"] == "Početno stanje"
    assert rows[-1]["created_by"] is None              # created by the system (no user)


def test_history_only_for_that_variant(warehouse, product):
    rows = warehouse.get(action(variant(product, "MAJ-L"), "stock-history")).data["results"]
    assert len(rows) == 1 and rows[0]["quantity_after"] == 3


def test_history_query_count(warehouse, product, django_assert_num_queries):
    v = variant(product, "MAJ-M")
    # 3 fixed staff-request queries + variant + count + movements with their staff user
    with django_assert_num_queries(6):
        warehouse.get(action(v, "stock-history"))


# --- Low stock --------------------------------------------------------------

def test_low_stock_lists_variants_at_or_below_threshold_emptiest_first(warehouse, product):
    response = warehouse.get(LOW_STOCK_URL)

    assert response.status_code == 200
    rows = response.data["results"]
    assert [r["sku"] for r in rows] == ["MAJ-XL", "MAJ-L"]    # 0, then 3; MAJ-M (20) is fine
    assert rows[1]["available"] == 3
    assert rows[1]["low_stock_threshold"] == 5
    assert rows[1]["product"]["name"] == "Majica"


def test_low_stock_counts_reservations(warehouse, product):
    reserve_stock({variant(product, "MAJ-M").id: 16})          # 20 on shelf, 4 available
    skus = [r["sku"] for r in warehouse.get(LOW_STOCK_URL).data["results"]]
    assert "MAJ-M" in skus


def test_low_stock_respects_each_variants_threshold(warehouse, product):
    Inventory.objects.filter(variant__sku="MAJ-M").update(low_stock_threshold=25)
    skus = [r["sku"] for r in warehouse.get(LOW_STOCK_URL).data["results"]]
    assert "MAJ-M" in skus


def test_low_stock_ignores_inactive_variants_and_non_active_products(warehouse, product):
    product.variants.filter(sku="MAJ-XL").update(is_active=False)
    create_product(name="Draft", slug="draft", variants=[{"sku": "DRF-1", "price": Decimal("1.00")}])

    skus = [r["sku"] for r in warehouse.get(LOW_STOCK_URL).data["results"]]
    assert skus == ["MAJ-L"]


def test_low_stock_query_count(warehouse, product, django_assert_num_queries):
    # 3 fixed + count + variants with product and inventory
    with django_assert_num_queries(5):
        warehouse.get(LOW_STOCK_URL)


# --- Low-stock threshold ----------------------------------------------------------

def test_threshold_is_saved_and_returned(warehouse, product):
    majica = variant(product, "MAJ-M")
    movements = StockMovement.objects.count()

    response = warehouse.post(action(majica, "threshold"), {"low_stock_threshold": 12}, format="json")

    assert response.status_code == 200, response.data
    assert response.data["low_stock_threshold"] == 12
    assert response.data["quantity"] == 20                       # stock untouched
    assert Inventory.objects.get(variant=majica).low_stock_threshold == 12
    assert StockMovement.objects.count() == movements           # nothing moved, nothing logged


def test_raising_the_threshold_puts_a_variant_on_the_low_stock_list(warehouse, product):
    warehouse.post(action(variant(product, "MAJ-M"), "threshold"), {"low_stock_threshold": 20}, format="json")
    skus = [r["sku"] for r in warehouse.get(LOW_STOCK_URL).data["results"]]
    assert "MAJ-M" in skus                                      # 20 available, limit 20


def test_threshold_zero_warns_only_when_sold_out(warehouse, product):
    warehouse.post(action(variant(product, "MAJ-L"), "threshold"), {"low_stock_threshold": 0}, format="json")
    skus = [r["sku"] for r in warehouse.get(LOW_STOCK_URL).data["results"]]
    assert skus == ["MAJ-XL"]                                   # MAJ-L (3 left) no longer listed


@pytest.mark.parametrize("body", [{"low_stock_threshold": -1}, {"low_stock_threshold": "pet"}, {}])
def test_threshold_rejects_bad_values(warehouse, product, body):
    response = warehouse.post(action(variant(product, "MAJ-M"), "threshold"), body, format="json")
    assert response.status_code == 400
    assert Inventory.objects.get(variant__sku="MAJ-M").low_stock_threshold == 5


def test_threshold_needs_change_inventory(staff_with, client_for, customer, product):
    url = action(variant(product, "MAJ-M"), "threshold")
    catalog = staff_with("view_inventory", "view_productvariant", "change_productvariant")
    assert catalog.post(url, {"low_stock_threshold": 1}, format="json").status_code == 403
    assert client_for(customer).post(url, {"low_stock_threshold": 1}, format="json").status_code == 403
    assert Inventory.objects.get(variant__sku="MAJ-M").low_stock_threshold == 5


# --- Stock list --------------------------------------------------------------

STOCK_URL = "/api/staff/stock/"


def skus(client, query=""):
    return [r["sku"] for r in client.get(STOCK_URL + query).data["results"]]


def test_stock_list_needs_view_inventory(client_for, customer, staff_with, product):
    assert client_for(customer).get(STOCK_URL).status_code == 403
    assert staff_with("view_product", "view_productvariant").get(STOCK_URL).status_code == 403
    # Katalog sees stock (view_inventory) without being able to change it.
    assert staff_with("view_inventory").get(STOCK_URL).status_code == 200


def test_stock_list_rows_by_sku_with_numbers_and_product(warehouse, product):
    reserve_stock({variant(product, "MAJ-M").id: 2})
    rows = warehouse.get(STOCK_URL).data["results"]

    assert [r["sku"] for r in rows] == ["MAJ-L", "MAJ-M", "MAJ-XL"]
    majica_m = rows[1]
    assert (majica_m["quantity"], majica_m["reserved_quantity"], majica_m["available"]) == (20, 2, 18)
    assert majica_m["low_stock_threshold"] == 5
    assert majica_m["product"] == {
        "id": str(product.id), "name": "Majica", "slug": "majica", "status": "active",
    }


def test_stock_list_has_drafts_but_not_archived_or_inactive(warehouse, product):
    product.variants.filter(sku="MAJ-XL").update(is_active=False)
    create_product(name="Nova krema", slug="nova-krema", variants=[{"sku": "NK-1", "price": Decimal("1.00")}])
    create_product(name="Stara krema", slug="stara-krema", status=Product.Status.ARCHIVED,
                   variants=[{"sku": "SK-1", "price": Decimal("1.00")}])

    assert skus(warehouse) == ["MAJ-L", "MAJ-M", "NK-1"]


def test_stock_list_search_by_sku_or_product_name(warehouse, product):
    create_product(name="Krema za lice", slug="krema", variants=[{"sku": "KR-50", "price": Decimal("1.00")}])

    assert skus(warehouse, "?search=maj-x") == ["MAJ-XL"]
    assert skus(warehouse, "?search=KREMA") == ["KR-50"]


def test_stock_list_levels_count_only_what_is_for_sale(warehouse, product):
    # A draft at 0 is neither low nor sold out: it isn't for sale yet.
    create_product(name="Nova krema", slug="nova-krema", variants=[{"sku": "NK-1", "price": Decimal("1.00")}])
    reserve_stock({variant(product, "MAJ-M").id: 16})            # 20 on shelf, 4 available

    assert skus(warehouse, "?level=low") == ["MAJ-L", "MAJ-M", "MAJ-XL"]
    assert skus(warehouse, "?level=out") == ["MAJ-XL"]


def test_stock_list_low_level_uses_each_variants_threshold(warehouse, product):
    Inventory.objects.filter(variant__sku="MAJ-L").update(low_stock_threshold=0)
    assert skus(warehouse, "?level=low") == ["MAJ-XL"]


def test_stock_list_ordering(warehouse, product):
    create_product(name="Antiperspirant", slug="anti", variants=[{"sku": "ZZ-1", "price": Decimal("1.00"), "stock": 7}])

    assert skus(warehouse, "?ordering=available,sku") == ["MAJ-XL", "MAJ-L", "ZZ-1", "MAJ-M"]
    assert skus(warehouse, "?ordering=product__name,sku") == ["ZZ-1", "MAJ-L", "MAJ-M", "MAJ-XL"]


def test_stock_list_rejects_an_unknown_level(warehouse, product):
    assert warehouse.get(STOCK_URL + "?level=everything").status_code == 400


def test_stock_list_query_count(warehouse, product, django_assert_num_queries):
    for n in range(10):
        create_product(name=f"P{n}", slug=f"p{n}", variants=[{"sku": f"P-{n}", "price": Decimal("1.00")}])
    # 3 fixed + count + variants with product and inventory, however many rows
    with django_assert_num_queries(5):
        warehouse.get(STOCK_URL)
