"""
Discounts step 3: codes in the checkout preview and in checkout itself.
"""
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Product
from catalog.services import create_product
from discounts.models import DiscountCode, DiscountUsage
from orders import services
from orders.models import Order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

D = Decimal
PREVIEW, CHECKOUT = "/api/checkout/preview/", "/api/checkout/"
ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def shop():
    majica = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE, variants=[
        {"sku": "MAJ-M", "price": D("1990.00"), "stock": 50},
    ]).variants.get()
    delivery = ShippingMethod.objects.create(name="Dostava na adresu", price=D("450.00"), free_over=D("5000.00"))
    return {"majica": majica, "delivery": delivery}


def new_cart(shop, quantity=2):
    cart = Cart.objects.create(token=new_cart_token())
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=quantity, price_at_add=D("1990.00"))
    return cart


def preview(cart, shop, code="", email=""):
    return APIClient().post(PREVIEW, {"cart_id": str(cart.pk), "shipping_method": str(shop["delivery"].pk),
                                      "discount_code": code, "email": email},
                            format="json", HTTP_X_CART_TOKEN=cart.token)


def checkout(cart, shop, total, code="", email="kupac@example.com"):
    return APIClient().post(CHECKOUT, {
        "cart_id": str(cart.pk), "email": email, "phone": "060 1234567",
        "shipping_method": str(shop["delivery"].pk), "shipping_address": ADDRESS,
        "discount_code": code, "expected_total": total,
    }, format="json", HTTP_X_CART_TOKEN=cart.token)


@pytest.fixture
def zima():
    return DiscountCode.objects.create(code="ZIMA10", type="percentage", value=D("10"))


# --- Preview ------------------------------------------------------------------------

def test_preview_without_code(shop):
    response = preview(new_cart(shop), shop)
    assert response.status_code == 200
    assert response.data == {"subtotal": "3980.00", "discount_total": "0.00", "shipping_total": "450.00",
                             "grand_total": "4430.00", "tax_rate": "20.00", "tax_total": "738.33",
                             "discount_code": None}


def test_preview_with_code_in_any_case(shop, zima):
    response = preview(new_cart(shop), shop, code=" zima10 ")
    assert (response.data["discount_total"], response.data["grand_total"]) == ("398.00", "4032.00")
    assert response.data["discount_code"] == "ZIMA10"


def test_preview_free_shipping_code(shop):
    DiscountCode.objects.create(code="DOSTAVA", type="free_shipping")
    response = preview(new_cart(shop), shop, code="DOSTAVA")
    assert (response.data["shipping_total"], response.data["grand_total"]) == ("0.00", "3980.00")


@pytest.mark.parametrize("make, error", [
    (lambda: None, "discount_not_found"),
    (lambda: DiscountCode.objects.create(code="ZIMA10", type="percentage", value=D("10"), is_active=False),
     "discount_inactive"),
    (lambda: DiscountCode.objects.create(code="ZIMA10", type="percentage", value=D("10"),
                                         ends_at=timezone.now() - timedelta(days=1)), "discount_expired"),
    (lambda: DiscountCode.objects.create(code="ZIMA10", type="percentage", value=D("10"),
                                         min_order_amount=D("10000.00")), "discount_min_order"),
])
def test_preview_unusable_code_is_400_with_code(shop, make, error):
    make()
    response = preview(new_cart(shop), shop, code="ZIMA10")
    assert (response.status_code, response.data["code"]) == (400, error)


def test_preview_min_order_tells_how_much(shop):
    DiscountCode.objects.create(code="VELIKA", type="fixed_amount", value=D("1000"), min_order_amount=D("10000"))
    response = preview(new_cart(shop), shop, code="VELIKA")
    assert response.data["min_order_amount"] == "10000.00"             # a string, like all money


def test_preview_checks_per_email_limit_only_when_email_is_given(shop, zima):
    zima.usage_limit_per_email = 1
    zima.save()
    checkout(new_cart(shop), shop, "4032.00", code="ZIMA10")             # kupac@example.com used it

    assert preview(new_cart(shop), shop, code="ZIMA10").status_code == 200          # no email yet
    response = preview(new_cart(shop), shop, code="ZIMA10", email="KUPAC@example.com")
    assert response.data["code"] == "discount_already_used"


def test_preview_saves_nothing(shop, zima):
    cart = new_cart(shop)
    preview(cart, shop, code="ZIMA10")
    cart.refresh_from_db()
    assert cart.status == "active"
    assert not Order.objects.exists() and not DiscountUsage.objects.exists()


def test_preview_of_someone_elses_cart_is_404(shop):
    cart = new_cart(shop)
    response = APIClient().post(PREVIEW, {"cart_id": str(cart.pk), "shipping_method": str(shop["delivery"].pk)},
                                format="json", HTTP_X_CART_TOKEN="wrong")
    assert response.status_code == 404


def test_preview_is_throttled(shop):
    cart, client = new_cart(shop), APIClient()
    body = {"cart_id": str(cart.pk), "shipping_method": str(shop["delivery"].pk), "discount_code": "GUESS"}
    statuses = [client.post(PREVIEW, body, format="json", HTTP_X_CART_TOKEN=cart.token).status_code
                for _ in range(31)]
    assert statuses[-1] == 429


# --- Checkout ----------------------------------------------------------------------------

def test_checkout_with_code(shop, zima):
    response = checkout(new_cart(shop), shop, "4032.00", code="zima10", email="Kupac@Example.com")

    assert response.status_code == 201, response.data
    assert (response.data["discount_code"], response.data["discount_total"]) == ("ZIMA10", "398.00")
    order = Order.objects.get()
    usage = DiscountUsage.objects.get()
    assert (usage.discount_code, usage.order, usage.email) == (zima, order, "kupac@example.com")


def test_expected_total_must_include_the_discount(shop, zima):
    response = checkout(new_cart(shop), shop, "4430.00", code="ZIMA10")    # total without discount
    assert response.status_code == 409
    assert (response.data["code"], response.data["grand_total"], response.data["discount_total"]) == \
        ("price_changed", "4032.00", "398.00")
    assert not DiscountUsage.objects.exists()


def test_unusable_code_at_checkout_creates_nothing(shop, zima):
    zima.is_active = False
    zima.save()
    response = checkout(new_cart(shop), shop, "4032.00", code="ZIMA10")
    assert (response.status_code, response.data["code"]) == (400, "discount_inactive")
    assert not Order.objects.exists()


def test_per_email_limit_at_checkout(shop, zima):
    zima.usage_limit_per_email = 1
    zima.save()
    assert checkout(new_cart(shop), shop, "4032.00", code="ZIMA10").status_code == 201
    response = checkout(new_cart(shop), shop, "4032.00", code="ZIMA10", email="KUPAC@example.com")
    assert response.data["code"] == "discount_already_used"


def test_checkout_stores_the_email_key(shop, zima):
    checkout(new_cart(shop), shop, "4032.00", code="ZIMA10", email="Kupac+zima@Example.com")
    usage = DiscountUsage.objects.get()
    assert (usage.email, usage.email_key) == ("kupac+zima@example.com", "kupac@example.com")


def test_per_customer_limit_at_checkout_checks_the_phone(shop, zima):
    zima.usage_limit_per_email = 1
    zima.save()
    assert checkout(new_cart(shop), shop, "4032.00", code="ZIMA10").status_code == 201
    response = checkout(new_cart(shop), shop, "4032.00", code="ZIMA10", email="drugi@example.com")   # same phone
    assert (response.status_code, response.data["code"]) == (400, "discount_already_used")


def test_retry_does_not_use_the_code_twice(shop, zima):
    cart = new_cart(shop)
    checkout(cart, shop, "4032.00", code="ZIMA10")
    response = checkout(cart, shop, "4032.00", code="ZIMA10")
    assert response.status_code == 200
    assert DiscountUsage.objects.count() == 1


def test_cancelled_order_gives_the_use_back(shop):
    once = DiscountCode.objects.create(code="JEDNOM", type="fixed_amount", value=D("500"), usage_limit=1)
    first = checkout(new_cart(shop), shop, "3930.00", code="JEDNOM")
    assert checkout(new_cart(shop), shop, "3930.00", code="JEDNOM").data["code"] == "discount_used_up"

    services.cancel_order(Order.objects.get(order_number=first.data["order_number"]), by=None, reason="Odustao")

    assert checkout(new_cart(shop), shop, "3930.00", code="JEDNOM").status_code == 201


def test_confirmation_email_shows_a_free_shipping_code(shop, mailoutbox, django_capture_on_commit_callbacks):
    DiscountCode.objects.create(code="DOSTAVA", type="free_shipping")
    with django_capture_on_commit_callbacks(execute=True):
        assert checkout(new_cart(shop), shop, "3980.00", code="DOSTAVA").status_code == 201

    body = mailoutbox[0].body
    assert "Kod DOSTAVA: besplatna dostava" in body
    assert "Dostava: 0,00 RSD" in body
    assert "Popust" not in body                          # no money off the goods, so no discount line


def test_confirmation_email_shows_the_discount(shop, zima, mailoutbox, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        checkout(new_cart(shop), shop, "4032.00", code="ZIMA10")
    assert "Popust (ZIMA10): -398,00 RSD" in mailoutbox[0].body
    assert "Ukupno: 4.032,00 RSD" in mailoutbox[0].body