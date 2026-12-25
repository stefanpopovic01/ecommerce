from decimal import Decimal

import pytest
from django.contrib.auth.models import Permission
from django.core.exceptions import ValidationError
from rest_framework.test import APIClient

from shipping.couriers import CourierError, ManualProvider, get_provider
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

PUBLIC = "/api/shipping-methods/"
STAFF = "/api/staff/shipping-methods/"


@pytest.fixture
def methods():
    address = ShippingMethod.objects.create(
        name="Dostava na adresu", price=Decimal("450.00"), free_over=Decimal("5000.00"), sort_order=1,
        estimated_days_min=2, estimated_days_max=3)
    pickup = ShippingMethod.objects.create(
        name="Lično preuzimanje", price=Decimal("0.00"), requires_address=False, sort_order=2)
    old = ShippingMethod.objects.create(name="Stari kurir", price=Decimal("300.00"), is_active=False)
    return {"address": address, "pickup": pickup, "old": old}


@pytest.fixture
def staff_with(make_user, client_for):
    counter = iter(range(1000))

    def _make(*codenames):
        user = make_user(email=f"staff{next(counter)}@example.com", is_staff=True)
        user.user_permissions.set(
            Permission.objects.filter(content_type__app_label="shipping", codename__in=codenames))
        return client_for(user)
    return _make


# --- The free-shipping rule -------------------------------------------------

@pytest.mark.parametrize("subtotal, expected", [
    ("0.00", "450.00"),
    ("4999.99", "450.00"),
    ("5000.00", "0.00"),        # "over" means "at least": 5000 exactly is free
    ("12000.00", "0.00"),
])
def test_price_for_subtotal(methods, subtotal, expected):
    assert methods["address"].price_for(Decimal(subtotal)) == Decimal(expected)


def test_without_threshold_never_free(methods):
    methods["address"].free_over = None
    assert methods["address"].price_for(Decimal("1000000")) == Decimal("450.00")


# --- Public list --------------------------------------------------------------

def test_public_list_shows_only_active_in_order(methods):
    response = APIClient().get(PUBLIC)
    assert response.status_code == 200
    assert [m["name"] for m in response.data] == ["Dostava na adresu", "Lično preuzimanje"]
    assert "courier" not in response.data[0]          # internal detail
    assert response.data[0]["price_for_cart"] is None


def test_public_list_with_subtotal(methods):
    response = APIClient().get(PUBLIC, {"subtotal": "5200"})
    prices = {m["name"]: m["price_for_cart"] for m in response.data}
    assert prices == {"Dostava na adresu": "0.00", "Lično preuzimanje": "0.00"}

    response = APIClient().get(PUBLIC, {"subtotal": "1990.00"})
    assert response.data[0]["price_for_cart"] == "450.00"


@pytest.mark.parametrize("bad", ["abc", "-5", "NaN", "Infinity"])
def test_public_list_bad_subtotal(methods, bad):
    assert APIClient().get(PUBLIC, {"subtotal": bad}).status_code == 400


def test_public_list_ignores_expired_token(methods):
    response = APIClient().get(PUBLIC, HTTP_AUTHORIZATION="Bearer expired.or.garbage")
    assert response.status_code == 200


def test_public_list_is_one_query(methods, django_assert_num_queries):
    with django_assert_num_queries(1):
        APIClient().get(PUBLIC)


# --- Staff -----------------------------------------------------------------------

def test_staff_lists_inactive_too(methods, staff_with):
    response = staff_with("view_shippingmethod").get(STAFF)
    assert response.status_code == 200
    assert len(response.data) == 3
    assert response.data[0]["courier"] == "manual"


def test_staff_creates_method(staff_with):
    client = staff_with("view_shippingmethod", "add_shippingmethod")
    response = client.post(STAFF, {"name": "Brza dostava", "price": "790.00"}, format="json")
    assert response.status_code == 201, response.data
    method = ShippingMethod.objects.get()
    assert (method.courier, method.requires_address, method.free_over) == ("manual", True, None)


def test_staff_deactivates_method(methods, staff_with):
    client = staff_with("view_shippingmethod", "change_shippingmethod")
    response = client.patch(f"{STAFF}{methods['address'].pk}/", {"is_active": False}, format="json")
    assert response.status_code == 200
    assert len(APIClient().get(PUBLIC).data) == 1


@pytest.mark.parametrize("payload, field", [
    ({"name": "X", "price": "100", "courier": "dhl"}, "courier"),     # no adapter for it
    ({"name": "X", "price": "-1"}, "price"),
    ({"name": "X", "price": "100", "free_over": "0"}, "free_over"),
])
def test_staff_create_validation(staff_with, payload, field):
    client = staff_with("view_shippingmethod", "add_shippingmethod")
    response = client.post(STAFF, payload, format="json")
    assert response.status_code == 400
    assert field in response.data


def test_public_list_shows_delivery_days(methods):
    first = APIClient().get(PUBLIC).data[0]
    assert (first["estimated_days_min"], first["estimated_days_max"]) == (2, 3)


def test_staff_days_min_above_max_rejected(methods, staff_with):
    client = staff_with("view_shippingmethod", "add_shippingmethod", "change_shippingmethod")
    response = client.post(STAFF, {"name": "X", "price": "100", "estimated_days_min": 5,
                                   "estimated_days_max": 2}, format="json")
    assert response.status_code == 400 and "estimated_days_max" in response.data
    # PATCH sends only one side: still compared with the saved max (3)
    response = client.patch(f"{STAFF}{methods['address'].pk}/", {"estimated_days_min": 4}, format="json")
    assert response.status_code == 400


def test_database_refuses_days_min_above_max():
    from django.db import IntegrityError
    with pytest.raises(IntegrityError):
        ShippingMethod.objects.create(name="X", price=Decimal("1"), estimated_days_min=5, estimated_days_max=2)


def test_staff_cannot_delete(methods, staff_with):
    client = staff_with("view_shippingmethod", "delete_shippingmethod")
    assert client.delete(f"{STAFF}{methods['old'].pk}/").status_code == 405


def test_staff_needs_permissions(methods, staff_with, client_for, customer):
    assert client_for(customer).get(STAFF).status_code == 403
    assert staff_with().get(STAFF).status_code == 403                      # no view perm
    viewer = staff_with("view_shippingmethod")
    assert viewer.post(STAFF, {"name": "X", "price": "1"}, format="json").status_code == 403
    assert viewer.patch(f"{STAFF}{methods['address'].pk}/", {"price": "1"}, format="json").status_code == 403


# --- Couriers -------------------------------------------------------------------------

def test_manual_provider_takes_typed_tracking_number():
    result = get_provider("manual").create_shipment(shipment=None, tracking_number="  DE123456789RS ")
    assert result.tracking_number == "DE123456789RS"


def test_manual_provider_requires_tracking_number():
    with pytest.raises(CourierError):
        ManualProvider().create_shipment(shipment=None, tracking_number=" ")


def test_unknown_courier():
    with pytest.raises(CourierError):
        get_provider("dhl")


def test_model_rejects_unknown_courier():
    method = ShippingMethod(name="X", price=Decimal("1"), courier="dhl")
    with pytest.raises(ValidationError):
        method.full_clean()

# --- Order (the panel's ↑↓) -----------------------------------------------------

def test_reorder_sets_the_order_checkout_shows(methods, staff_with):
    new_order = [methods["pickup"].pk, methods["old"].pk, methods["address"].pk]
    response = staff_with("change_shippingmethod").post(
        f"{STAFF}reorder/", {"method_ids": [str(pk) for pk in new_order]}, format="json")
    assert response.status_code == 200, response.data
    # The answer is the whole list in the new order, switched-off ones included.
    assert [row["id"] for row in response.data] == [str(pk) for pk in new_order]
    assert [row["sort_order"] for row in response.data] == [0, 1, 2]
    public = APIClient().get(PUBLIC).data
    assert [row["name"] for row in public] == ["Lično preuzimanje", "Dostava na adresu"]


@pytest.mark.parametrize("pick", [
    lambda m: [m["pickup"].pk, m["address"].pk],                        # one missing
    lambda m: [m["pickup"].pk, m["address"].pk, m["address"].pk],       # one twice
])
def test_reorder_needs_every_method_once(methods, staff_with, pick):
    response = staff_with("change_shippingmethod").post(
        f"{STAFF}reorder/", {"method_ids": [str(pk) for pk in pick(methods)]}, format="json")
    assert response.status_code == 400 and "method_ids" in response.data
    assert list(ShippingMethod.objects.order_by("sort_order").values_list("sort_order", flat=True)) == [0, 1, 2]


def test_reorder_needs_change_permission(methods, staff_with):
    ids = [str(m.pk) for m in methods.values()]
    assert staff_with("view_shippingmethod").post(f"{STAFF}reorder/", {"method_ids": ids},
                                                  format="json").status_code == 403


# --- Couriers ---------------------------------------------------------------------

def test_couriers_lists_the_manual_one(staff_with):
    response = staff_with("view_shippingmethod").get(f"{STAFF}couriers/")
    assert response.status_code == 200
    assert [row["code"] for row in response.data] == ["manual"]


def test_couriers_needs_view_permission(staff_with):
    assert staff_with().get(f"{STAFF}couriers/").status_code == 403
