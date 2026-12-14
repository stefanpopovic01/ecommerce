"""
Limits against fake cash-on-delivery orders (docs/decisions.md, "Fake orders").

Checkout needs no payment and takes stock off the shelf at once, so without limits
a script could "buy" the whole shop. Two limits: pending orders per customer
(CHECKOUT_MAX_OPEN_ORDERS, 3) and units per variant (CART_MAX_QUANTITY_PER_LINE, 10).
"""
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Inventory, Product
from catalog.services import create_product
from orders import services
from orders.models import Order
from orders.services import CheckoutError, place_order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

D = Decimal
ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}
EMAIL, PHONE = "kupac@example.com", "+381601234567"


@pytest.fixture
def shop():
    variant = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE, variants=[
        {"sku": "MAJ-M", "price": D("1000.00"), "stock": 100},
    ]).variants.get()
    method = ShippingMethod.objects.create(name="Dostava", price=D("0.00"))
    return {"variant": variant, "method": method}


def guest_cart(shop, quantity=1, user=None):
    cart = Cart.objects.create(user=user) if user else Cart.objects.create(token=new_cart_token())
    CartItem.objects.create(cart=cart, variant=shop["variant"], quantity=quantity, price_at_add=D("1000.00"))
    return cart


def order(shop, email=EMAIL, phone=PHONE, user=None, cart=None, quantity=1):
    cart = cart or guest_cart(shop, quantity, user=user)
    placed, _ = place_order(
        cart_id=cart.pk, user=user, cart_token=cart.token, email=email, phone=phone,
        shipping_method_id=shop["method"].pk, shipping_address=ADDRESS, billing_address=ADDRESS,
        expected_total=D("1000.00") * cart.items.get().quantity,
    )
    return placed


def on_shelf(shop):
    return Inventory.objects.get(variant=shop["variant"]).quantity


# --- Pending orders per customer ---------------------------------------------------------

def test_fourth_pending_order_is_refused_and_takes_no_stock(shop):
    for _ in range(3):
        order(shop)
    stock_before = on_shelf(shop)

    with pytest.raises(CheckoutError) as refused:
        order(shop)

    assert refused.value.code == "too_many_open_orders"
    assert refused.value.details == {"limit": 3}
    assert Order.objects.count() == 3
    assert on_shelf(shop) == stock_before


@pytest.mark.parametrize("change", [
    {"email": "drugi@example.com"},          # same phone
    {"phone": "+381609999999"},              # same email
    {"email": "KUPAC@Example.com", "phone": "+381609999999"},   # email in other letters
])
def test_changing_one_contact_detail_does_not_help(shop, change):
    for _ in range(3):
        order(shop)

    with pytest.raises(CheckoutError, match="waiting for confirmation"):
        order(shop, **{"email": EMAIL, "phone": PHONE, **change})


def test_same_account_counts_with_new_email_and_phone(shop, make_user):
    me = make_user()
    for i in range(3):
        order(shop, user=me, email=f"adresa{i}@example.com", phone=f"+38160000000{i}")

    with pytest.raises(CheckoutError, match="waiting for confirmation"):
        order(shop, user=me, email="nova@example.com", phone="+381608888888")


def test_confirmed_and_cancelled_orders_free_a_place(shop, make_user):
    staff = make_user(email="osoblje@example.com", is_staff=True)
    first, second, _ = order(shop), order(shop), order(shop)

    services.confirm_order(first, by=staff)       # staff called the customer: a real order
    order(shop)
    services.cancel_order(second, by=staff, reason="Kupac nije dostupan")
    order(shop)

    assert Order.objects.filter(status="pending").count() == 3


def test_other_customers_are_not_affected(shop):
    for _ in range(3):
        order(shop)

    assert order(shop, email="neko.drugi@example.com", phone="+381607777777").status == "pending"


def test_retried_checkout_still_returns_its_order_at_the_limit(shop):
    cart = guest_cart(shop)
    first = order(shop, cart=cart)
    order(shop)
    order(shop)

    assert order(shop, cart=cart) == first        # the double click, not a fourth order


def test_limit_comes_from_settings(shop, settings):
    settings.CHECKOUT_MAX_OPEN_ORDERS = 1
    order(shop)

    with pytest.raises(CheckoutError, match="You already have 1 orders"):
        order(shop)


def test_api_answers_429_with_the_limit(shop):
    for _ in range(3):
        order(shop)
    cart = guest_cart(shop)

    response = APIClient().post("/api/checkout/", {
        "cart_id": str(cart.pk), "email": EMAIL, "phone": "060 1234567",
        "shipping_method": str(shop["method"].pk), "shipping_address": ADDRESS, "expected_total": "1000.00",
    }, format="json", HTTP_X_CART_TOKEN=cart.token)

    assert response.status_code == 429
    assert (response.data["code"], response.data["limit"]) == ("too_many_open_orders", 3)


# --- Units per variant ----------------------------------------------------------------------

def add(client, shop, quantity, token=None):
    headers = {"HTTP_X_CART_TOKEN": token} if token else {}
    return client.post("/api/cart/items/", {"variant": str(shop["variant"].pk), "quantity": quantity},
                       format="json", **headers)


def test_cart_refuses_more_than_ten(shop):
    response = add(APIClient(), shop, 11)

    assert response.status_code == 400
    assert (response.data["code"], response.data["max_quantity"]) == ("over_limit", 10)


def test_cart_refuses_quantities_that_add_up_past_ten(shop):
    client = APIClient()
    token = add(client, shop, 6).data["token"]

    response = add(client, shop, 5, token=token)

    assert response.status_code == 400
    assert Cart.objects.get(token=token).items.get().quantity == 6


def test_cart_refuses_changing_a_line_to_more_than_ten(shop):
    client = APIClient()
    created = add(client, shop, 2).data

    response = client.patch(f"/api/cart/items/{created['items'][0]['id']}/", {"quantity": 11},
                            format="json", HTTP_X_CART_TOKEN=created["token"])

    assert response.status_code == 400
    assert (response.data["code"], response.data["max_quantity"]) == ("over_limit", 10)


def test_merge_caps_the_line_at_ten(shop, make_user, client_for):
    me = make_user()
    guest_cart(shop, quantity=7, user=me)                 # the account's own cart
    guest = guest_cart(shop, quantity=8)

    response = client_for(me).post("/api/cart/merge/", HTTP_X_CART_TOKEN=guest.token)

    assert response.data["items"][0]["quantity"] == 10


def test_checkout_refuses_an_old_line_over_the_limit(shop, settings):
    cart = guest_cart(shop, quantity=11)                  # e.g. added before the limit was lowered

    with pytest.raises(CheckoutError) as refused:
        order(shop, cart=cart)

    assert refused.value.code == "over_limit"
    assert refused.value.details == {"skus": ["MAJ-M"], "max_quantity": 10}
    assert Order.objects.count() == 0


def test_cart_shows_an_old_line_over_the_limit_as_an_issue(shop):
    cart = guest_cart(shop, quantity=11)

    data = APIClient().get("/api/cart/", HTTP_X_CART_TOKEN=cart.token).data

    assert data["items"][0]["issue"] == "over_limit"
    assert data["has_issues"] is True


def test_line_limit_comes_from_settings(shop, settings):
    settings.CART_MAX_QUANTITY_PER_LINE = 2

    assert add(APIClient(), shop, 3).data["max_quantity"] == 2
