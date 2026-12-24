"""
Staff variant management: /api/staff/variants/
"""
from decimal import Decimal

import pytest
from django.contrib.auth.models import Permission
from rest_framework.test import APIClient

from catalog.models import Inventory, Product, ProductVariant, StockMovement
from catalog.services import create_product

pytestmark = pytest.mark.django_db

URL = "/api/staff/variants/"


def detail(variant):
    return f"{URL}{variant.pk}/"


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
    # Also allowed to change stock, like an administrator: most tests add starting stock.
    return staff_with("view_productvariant", "add_productvariant", "change_productvariant", "change_inventory")


@pytest.fixture
def catalog_only(staff_with):
    """Like the Katalog role: edits variants, can't change stock."""
    return staff_with("view_productvariant", "add_productvariant", "change_productvariant")


@pytest.fixture
def product():
    return create_product(
        name="Majica", slug="majica", status=Product.Status.ACTIVE,
        variants=[
            {"sku": "MAJ-M", "price": Decimal("1990.00"), "attributes": {"size": "M"}, "stock": 5},
            {"sku": "MAJ-L", "price": Decimal("1990.00"), "attributes": {"size": "L"}, "stock": 2},
        ],
    )


def new_variant(product, **overrides):
    data = {"product": str(product.pk), "sku": "MAJ-XL", "price": "2190.00",
            "attributes": {"size": "XL"}, "stock": 4}
    data.update(overrides)
    return data


# --- Permissions ------------------------------------------------------------

def test_customer_is_refused(client_for, customer, product):
    assert client_for(customer).post(URL, new_variant(product), format="json").status_code == 403


def test_view_only_staff_cannot_add_or_edit(staff_with, product):
    client = staff_with("view_productvariant")
    variant = product.variants.first()
    assert client.get(detail(variant)).status_code == 200
    assert client.post(URL, new_variant(product), format="json").status_code == 403
    assert client.patch(detail(variant), {"price": "1.00"}, format="json").status_code == 403


def test_no_list_and_no_delete(staff_with, product):
    client = staff_with("view_productvariant", "delete_productvariant")
    assert client.get(URL).status_code == 405
    assert client.delete(detail(product.variants.first())).status_code == 405


# --- Add a variant ------------------------------------------------------------

def test_add_variant_with_inventory_and_logged_starting_stock(manager, product):
    response = manager.post(URL, new_variant(product), format="json")

    assert response.status_code == 201, response.data
    assert response.data["sku"] == "MAJ-XL"
    assert response.data["quantity"] == 4
    assert "stock" not in response.data

    variant = ProductVariant.objects.get(sku="MAJ-XL")
    assert variant.product == product
    assert Inventory.objects.get(variant=variant).quantity == 4
    movement = StockMovement.objects.get(variant=variant)
    assert (movement.reason, movement.quantity_change, movement.note) == ("received", 4, "Početno stanje")
    assert movement.created_by is not None


def test_add_variant_without_stock(manager, product):
    response = manager.post(URL, new_variant(product, stock=0), format="json")
    assert response.status_code == 201
    assert response.data["quantity"] == 0
    assert not StockMovement.objects.filter(variant__sku="MAJ-XL").exists()


def test_new_variant_appears_in_the_shop(manager, product):
    manager.post(URL, new_variant(product), format="json")
    skus = [v["sku"] for v in APIClient().get("/api/products/majica/").data["variants"]]
    assert "MAJ-XL" in skus


def test_catalog_only_staff_cannot_add_starting_stock(catalog_only, product):
    response = catalog_only.post(URL, new_variant(product, stock=4), format="json")
    assert response.status_code == 400
    assert "stock" in response.data
    assert not ProductVariant.objects.filter(sku="MAJ-XL").exists()


def test_catalog_only_staff_can_add_a_variant_without_stock(catalog_only, product):
    response = catalog_only.post(URL, new_variant(product, stock=0), format="json")
    assert response.status_code == 201
    assert response.data["quantity"] == 0
    assert not StockMovement.objects.filter(variant__sku="MAJ-XL").exists()


def test_add_rejects_existing_sku(manager, product):
    response = manager.post(URL, new_variant(product, sku="MAJ-M"), format="json")
    assert response.status_code == 400
    assert "sku" in response.data


def test_add_rejects_unknown_product(manager, product):
    data = new_variant(product)
    data["product"] = "00000000-0000-0000-0000-000000000000"
    assert manager.post(URL, data, format="json").status_code == 400


def test_add_rejects_bad_prices_and_stock(manager, product):
    assert manager.post(URL, new_variant(product, price="-1.00"), format="json").status_code == 400
    assert manager.post(URL, new_variant(product, compare_at_price="2000.00"), format="json").status_code == 400
    assert manager.post(URL, new_variant(product, stock=-1), format="json").status_code == 400
    assert not ProductVariant.objects.filter(sku="MAJ-XL").exists()


# --- Edit ---------------------------------------------------------------------

def test_edit_price_and_attributes(manager, product):
    variant = product.variants.get(sku="MAJ-M")
    response = manager.patch(detail(variant), {"price": "1790.00", "attributes": {"size": "M", "fit": "slim"}},
                             format="json")

    assert response.status_code == 200
    variant.refresh_from_db()
    assert variant.price == Decimal("1790.00")
    assert variant.attributes == {"size": "M", "fit": "slim"}
    assert response.data["quantity"] == 5                 # full variant with stock comes back


def test_put_on_sale_and_remove_sale(manager, product):
    variant = product.variants.get(sku="MAJ-M")
    assert manager.patch(detail(variant), {"compare_at_price": "2490.00"}, format="json").status_code == 200
    assert manager.patch(detail(variant), {"compare_at_price": None}, format="json").status_code == 200
    variant.refresh_from_db()
    assert variant.compare_at_price is None


def test_lowering_compare_price_below_current_price_is_400(manager, product):
    variant = product.variants.get(sku="MAJ-M")
    response = manager.patch(detail(variant), {"compare_at_price": "1500.00"}, format="json")
    assert response.status_code == 400


def test_raising_price_above_existing_compare_price_is_400(manager, product):
    """Only price is sent; the check must use the variant's current sale price."""
    variant = product.variants.get(sku="MAJ-M")
    variant.compare_at_price = Decimal("2490.00")
    variant.save()
    response = manager.patch(detail(variant), {"price": "2500.00"}, format="json")
    assert response.status_code == 400


def test_edit_cannot_change_stock_or_product(manager, product):
    other = create_product(name="Druga", slug="druga", variants=[{"sku": "D-1", "price": Decimal("1.00")}])
    variant = product.variants.get(sku="MAJ-M")

    manager.patch(detail(variant), {"stock": 999, "product": str(other.pk)}, format="json")

    variant.refresh_from_db()
    assert variant.product == product
    assert variant.inventory.quantity == 5


def test_rename_sku_to_one_in_use_is_400(manager, product):
    variant = product.variants.get(sku="MAJ-M")
    assert manager.patch(detail(variant), {"sku": "MAJ-L"}, format="json").status_code == 400


# --- Deactivate -------------------------------------------------------------

def test_deactivate_hides_variant_from_shop(manager, product):
    variant = product.variants.get(sku="MAJ-L")
    assert manager.patch(detail(variant), {"is_active": False}, format="json").status_code == 200

    skus = [v["sku"] for v in APIClient().get("/api/products/majica/").data["variants"]]
    assert skus == ["MAJ-M"]


def test_cannot_deactivate_last_active_variant_of_active_product(manager, product):
    manager.patch(detail(product.variants.get(sku="MAJ-L")), {"is_active": False}, format="json")

    response = manager.patch(detail(product.variants.get(sku="MAJ-M")), {"is_active": False}, format="json")

    assert response.status_code == 400
    assert "is_active" in response.data
    assert product.variants.get(sku="MAJ-M").is_active is True


def test_last_variant_of_draft_can_be_deactivated(manager, product):
    product.status = Product.Status.DRAFT
    product.save()
    manager.patch(detail(product.variants.get(sku="MAJ-L")), {"is_active": False}, format="json")
    response = manager.patch(detail(product.variants.get(sku="MAJ-M")), {"is_active": False}, format="json")
    assert response.status_code == 200


def test_reactivate(manager, product):
    variant = product.variants.get(sku="MAJ-L")
    manager.patch(detail(variant), {"is_active": False}, format="json")
    assert manager.patch(detail(variant), {"is_active": True}, format="json").status_code == 200
    variant.refresh_from_db()
    assert variant.is_active is True