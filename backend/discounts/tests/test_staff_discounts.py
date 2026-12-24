"""
Discounts step 4: managing codes from the dashboard.
"""
from datetime import UTC, datetime
from decimal import Decimal

import pytest
from django.contrib.auth.models import Group, Permission
from django.core.management import call_command

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Product
from catalog.services import create_product
from discounts.models import DiscountCode
from orders import services
from orders.models import Order
from orders.services import place_order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

URL = "/api/staff/discount-codes/"
D = Decimal
ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def admin(make_user, client_for):
    user = make_user(email="admin@example.com", is_staff=True)
    user.user_permissions.set(Permission.objects.filter(content_type__app_label="discounts",
                                                        content_type__model="discountcode"))
    return client_for(user)


@pytest.fixture
def used_code():
    """ZIMA10 used on one active order and one cancelled order."""
    code = DiscountCode.objects.create(code="ZIMA10", type="percentage", value=D("10"))
    variant = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE,
                             variants=[{"sku": "MAJ-M", "price": D("1990.00"), "stock": 10}]).variants.get()
    method = ShippingMethod.objects.create(name="Dostava", price=D("450.00"))
    orders = []
    for email in ["ana@example.com", "petar@example.com"]:
        cart = Cart.objects.create(token=new_cart_token())
        CartItem.objects.create(cart=cart, variant=variant, quantity=1, price_at_add=D("1990.00"))
        order, _ = place_order(cart_id=cart.pk, user=None, cart_token=cart.token, email=email,
                               phone="+381601234567", shipping_method_id=method.pk, shipping_address=ADDRESS,
                               billing_address=ADDRESS, expected_total=D("2241.00"), discount_code="ZIMA10")
        orders.append(order)
    services.cancel_order(orders[1], by=None, reason="Odustao")
    return code


# --- Create ---------------------------------------------------------------------------

def test_create_percentage_code(admin):
    response = admin.post(URL, {"code": " zima10 ", "type": "percentage", "value": "10",
                                "description": "Zimska akcija, Instagram"}, format="json")
    assert response.status_code == 201, response.data
    assert (response.data["code"], response.data["times_used"]) == ("ZIMA10", 0)


@pytest.mark.parametrize("sent, stored_utc, shown", [
    ("2026-12-31T23:59:00", datetime(2026, 12, 31, 22, 59, tzinfo=UTC), "2026-12-31T23:59:00+01:00"),  # winter
    ("2027-07-31T23:59:00", datetime(2027, 7, 31, 21, 59, tzinfo=UTC), "2027-07-31T23:59:00+02:00"),   # summer
    ("2026-12-31T23:59:00Z", datetime(2026, 12, 31, 23, 59, tzinfo=UTC), "2027-01-01T00:59:00+01:00"),  # explicit UTC
])
def test_times_without_an_offset_are_the_shops_time(admin, sent, stored_utc, shown):
    response = admin.post(URL, {"code": "NOVA", "type": "percentage", "value": "10", "ends_at": sent},
                          format="json")
    assert response.status_code == 201, response.data
    assert DiscountCode.objects.get(code="NOVA").ends_at == stored_utc
    assert response.data["ends_at"] == shown


def test_free_shipping_value_is_forced_to_zero(admin):
    response = admin.post(URL, {"code": "DOSTAVA", "type": "free_shipping", "value": "50"}, format="json")
    assert response.status_code == 201
    assert response.data["value"] == "0.00"


@pytest.mark.parametrize("payload, field", [
    ({"code": "ab", "type": "percentage", "value": "10"}, "code"),               # too short
    ({"code": "ZIMA 10", "type": "percentage", "value": "10"}, "code"),          # space
    ({"code": "ŽIMA10", "type": "percentage", "value": "10"}, "code"),           # letters a customer can't always type
    ({"code": "ZIMA10", "type": "percentage", "value": "150"}, "value"),
    ({"code": "ZIMA10", "type": "percentage"}, "value"),
    ({"code": "ZIMA10", "type": "fixed_amount", "value": "0"}, "value"),
    ({"code": "ZIMA10", "type": "percentage", "value": "10", "usage_limit": 0}, "usage_limit"),
    ({"code": "ZIMA10", "type": "percentage", "value": "10",
      "starts_at": "2027-01-10T00:00:00Z", "ends_at": "2027-01-01T00:00:00Z"}, "ends_at"),
])
def test_create_validation(admin, payload, field):
    response = admin.post(URL, payload, format="json")
    assert response.status_code == 400
    assert field in response.data


def test_duplicate_code_in_other_case_is_refused(admin):
    DiscountCode.objects.create(code="ZIMA10", type="percentage", value=D("10"))
    response = admin.post(URL, {"code": "zima10", "type": "percentage", "value": "5"}, format="json")
    assert response.status_code == 400 and "code" in response.data


# --- List and usages ----------------------------------------------------------------------

def test_list_counts_uses_without_cancelled(admin, used_code):
    row = admin.get(URL).data["results"][0]
    assert (row["code"], row["times_used"]) == ("ZIMA10", 1)


def test_list_filters(admin):
    DiscountCode.objects.create(code="ZIMA10", type="percentage", value=D("10"), description="Zima")
    DiscountCode.objects.create(code="DOSTAVA", type="free_shipping", is_active=False)
    assert [r["code"] for r in admin.get(f"{URL}?is_active=true").data["results"]] == ["ZIMA10"]
    assert [r["code"] for r in admin.get(f"{URL}?type=free_shipping").data["results"]] == ["DOSTAVA"]
    assert [r["code"] for r in admin.get(f"{URL}?search=zim").data["results"]] == ["ZIMA10"]


def test_has_been_used_counts_cancelled_orders_too(admin, used_code):
    DiscountCode.objects.create(code="NOVA", type="percentage", value=D("5"))
    for order in Order.objects.exclude(status="cancelled"):
        services.cancel_order(order, by=None, reason="Odustao")
    rows = {r["code"]: r for r in admin.get(URL).data["results"]}
    # Every use was cancelled: none counts, but code, type and value stay locked.
    assert (rows["ZIMA10"]["times_used"], rows["ZIMA10"]["has_been_used"]) == (0, True)
    assert (rows["NOVA"]["times_used"], rows["NOVA"]["has_been_used"]) == (0, False)


def test_create_and_update_responses_include_has_been_used(admin, used_code):
    created = admin.post(URL, {"code": "NOVA", "type": "percentage", "value": "5"}, format="json")
    assert created.data["has_been_used"] is False
    updated = admin.patch(f"{URL}{used_code.pk}/", {"description": "x"}, format="json")
    assert updated.data["has_been_used"] is True


def test_usages_list_shows_every_order_with_its_status(admin, used_code):
    rows = admin.get(f"{URL}{used_code.pk}/usages/").data["results"]
    assert sorted((r["email"], r["order_status"]) for r in rows) == [
        ("ana@example.com", "pending"), ("petar@example.com", "cancelled")]
    assert rows[0]["discount_total"] == "199.00"


# --- After a code has been used ----------------------------------------------------------------

@pytest.mark.parametrize("change", [{"code": "ZIMA20"}, {"type": "fixed_amount"}, {"value": "20"}])
def test_used_code_keeps_its_code_type_and_value(admin, used_code, change):
    response = admin.patch(f"{URL}{used_code.pk}/", change, format="json")
    assert response.status_code == 400
    assert list(change)[0] in response.data


def test_used_code_can_still_be_deactivated_and_limited(admin, used_code):
    response = admin.patch(f"{URL}{used_code.pk}/", {"is_active": False, "usage_limit": 50,
                                                     "ends_at": "2030-01-01T00:00:00Z"}, format="json")
    assert response.status_code == 200, response.data
    assert (response.data["is_active"], response.data["usage_limit"], response.data["times_used"]) == (False, 50, 1)


def test_sending_the_same_value_again_is_not_a_change(admin, used_code):
    response = admin.patch(f"{URL}{used_code.pk}/", {"code": "zima10", "value": "10.00", "description": "x"},
                           format="json")
    assert response.status_code == 200


def test_unused_code_can_be_changed_freely(admin):
    code = DiscountCode.objects.create(code="ZIMA10", type="percentage", value=D("10"))
    response = admin.patch(f"{URL}{code.pk}/", {"code": "ZIMA15", "value": "15"}, format="json")
    assert (response.status_code, response.data["code"]) == (200, "ZIMA15")


def test_used_code_cannot_be_deleted(admin, used_code):
    response = admin.delete(f"{URL}{used_code.pk}/")
    assert (response.status_code, response.data["code"]) == (409, "discount_used")
    assert DiscountCode.objects.filter(pk=used_code.pk).exists()


def test_unused_code_can_be_deleted(admin):
    code = DiscountCode.objects.create(code="GRESKA", type="percentage", value=D("10"))
    assert admin.delete(f"{URL}{code.pk}/").status_code == 204


# --- Who ----------------------------------------------------------------------------------------

def test_only_administrator_group_manages_codes(make_user, client_for):
    call_command("setup_groups")
    for group, allowed in [("Administrator", True), ("Katalog", False), ("Magacin", False), ("Podrška", False)]:
        user = make_user(email=f"{group}@example.com", is_staff=True)
        user.groups.add(Group.objects.get(name=group))
        client = client_for(user)
        expected = 201 if allowed else 403
        response = client.post(URL, {"code": f"TEST{group[:3].upper()}", "type": "percentage", "value": "5"},
                               format="json")
        assert response.status_code == expected, group


def test_customers_are_refused(client_for, customer):
    assert client_for(customer).get(URL).status_code == 403