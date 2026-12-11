"""
The setup_groups command, and that each group can do its job (and nothing more) through the staff API.
"""
from decimal import Decimal

import pytest
from django.contrib.auth.models import Group, Permission
from django.core.management import call_command

from accounts.management.commands.setup_groups import GROUPS
from catalog.models import Product
from catalog.services import create_product

pytestmark = pytest.mark.django_db


def perms_of(group_name):
    return set(
        f"{app}.{code}" for app, code in
        Group.objects.get(name=group_name).permissions.values_list("content_type__app_label", "codename")
    )


def test_creates_every_group_with_exactly_its_permissions():
    call_command("setup_groups")
    for name, expected in GROUPS.items():
        assert perms_of(name) == set(expected), name


def test_running_twice_changes_nothing():
    call_command("setup_groups")
    call_command("setup_groups")
    assert Group.objects.filter(name__in=GROUPS).count() == len(GROUPS)


def test_resets_permissions_added_by_hand():
    call_command("setup_groups")
    extra = Permission.objects.get(content_type__app_label="catalog", codename="delete_product")
    Group.objects.get(name="Magacin").permissions.add(extra)

    call_command("setup_groups")

    assert "catalog.delete_product" not in perms_of("Magacin")


def test_no_group_can_delete_products_or_variants_or_edit_history():
    call_command("setup_groups")
    forbidden = {"catalog.delete_product", "catalog.delete_productvariant", "catalog.add_stockmovement",
                 "catalog.change_stockmovement", "catalog.delete_stockmovement", "catalog.add_inventory",
                 "catalog.delete_inventory"}
    for name in GROUPS:
        assert not (perms_of(name) & forbidden), name


# --- Each group through the real API ------------------------------------------

@pytest.fixture
def member(make_user, client_for):
    call_command("setup_groups")
    counter = iter(range(1000))

    def _member(group_name):
        user = make_user(email=f"{next(counter)}@example.com", is_staff=True)
        user.groups.add(Group.objects.get(name=group_name))
        return client_for(user)
    return _member


@pytest.fixture
def variant():
    product = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE,
                             variants=[{"sku": "MAJ-M", "price": Decimal("1990.00"), "stock": 5}])
    return product.variants.get()


def receive(client, variant):
    return client.post(f"/api/staff/variants/{variant.pk}/receive/", {"quantity": 3}, format="json")


def change_price(client, variant):
    return client.patch(f"/api/staff/variants/{variant.pk}/", {"price": "1790.00"}, format="json")


def test_magacin_changes_stock_but_not_prices(member, variant):
    client = member("Magacin")
    assert receive(client, variant).status_code == 200
    assert change_price(client, variant).status_code == 403
    assert client.get("/api/staff/stock/low/").status_code == 200


def test_katalog_changes_prices_but_not_stock(member, variant):
    client = member("Katalog")
    assert change_price(client, variant).status_code == 200
    assert receive(client, variant).status_code == 403
    assert client.get(f"/api/staff/products/{variant.product_id}/").status_code == 200


def test_podrska_only_reads(member, variant):
    client = member("Podrška")
    assert client.get(f"/api/staff/products/{variant.product_id}/").status_code == 200
    assert change_price(client, variant).status_code == 403
    assert receive(client, variant).status_code == 403


def test_administrator_does_both(member, variant):
    client = member("Administrator")
    assert change_price(client, variant).status_code == 200
    assert receive(client, variant).status_code == 200


def test_fails_loudly_on_a_typo(monkeypatch):
    from django.core.management.base import CommandError
    from accounts.management.commands import setup_groups
    monkeypatch.setitem(setup_groups.GROUPS, "Magacin", ["catalog.view_inventoryy"])
    with pytest.raises(CommandError, match="view_inventoryy"):
        call_command("setup_groups")
    assert not Group.objects.filter(name="Administrator").exists()   # nothing half-done