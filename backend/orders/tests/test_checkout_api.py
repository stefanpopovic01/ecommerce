"""
Step 5: POST /api/checkout/, the HTTP side of place_order.
"""
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from cart.models import Cart, CartItem, new_cart_token
from catalog.inventory import adjust_stock
from catalog.models import Product
from catalog.services import create_product
from orders.models import Order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

URL = "/api/checkout/"
D = Decimal
ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def shop():
    majica = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE, variants=[
        {"sku": "MAJ-M", "price": D("1990.00"), "stock": 5},
    ]).variants.get()
    delivery = ShippingMethod.objects.create(name="Dostava na adresu", price=D("450.00"), free_over=D("5000.00"))
    pickup = ShippingMethod.objects.create(name="Lično preuzimanje", price=D("0.00"), requires_address=False)
    return {"majica": majica, "delivery": delivery, "pickup": pickup}


@pytest.fixture
def cart(shop):
    cart = Cart.objects.create(token=new_cart_token())
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=2, price_at_add=D("1990.00"))
    return cart


def body(cart, method, total="4430.00", **overrides):
    data = {"cart_id": str(cart.pk), "email": "kupac@example.com", "phone": "060 1234567",
            "shipping_method": str(method.pk), "shipping_address": ADDRESS, "expected_total": total}
    data.update(overrides)
    return {k: v for k, v in data.items() if v is not None}


def post_as_guest(cart, data):
    return APIClient().post(URL, data, format="json", HTTP_X_CART_TOKEN=cart.token)


# --- Success and retry -----------------------------------------------------------------

def test_guest_checkout_returns_201_with_the_order(cart, shop):
    response = post_as_guest(cart, body(cart, shop["delivery"]))

    assert response.status_code == 201, response.data
    data = response.data
    assert data["order_number"].startswith("SR-")
    assert (data["status"], data["payment_method"], data["payment_status"]) == ("pending", "cod", "unpaid")
    assert (data["subtotal"], data["shipping_total"], data["grand_total"], data["tax_total"]) == \
        ("3980.00", "450.00", "4430.00", "738.33")
    assert data["phone"] == "+381601234567"                         # stored in international form
    assert data["billing_address"] == data["shipping_address"]      # "same as shipping" by default
    assert data["items"][0]["sku"] == "MAJ-M"


def test_retry_returns_200_with_the_same_order(cart, shop):
    first = post_as_guest(cart, body(cart, shop["delivery"]))
    second = post_as_guest(cart, body(cart, shop["delivery"]))

    assert (first.status_code, second.status_code) == (201, 200)
    assert second.data["order_number"] == first.data["order_number"]
    assert Order.objects.count() == 1


def test_customer_uses_account_email(shop, make_user, client_for):
    user = make_user(email="marko@example.com")
    cart = Cart.objects.create(user=user)
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=1, price_at_add=D("1990.00"))

    response = client_for(user).post(URL, body(cart, shop["delivery"], "2440.00", email=None), format="json")

    assert response.status_code == 201, response.data
    assert response.data["email"] == "marko@example.com"
    assert Order.objects.get().user == user


def test_separate_billing_address(cart, shop):
    billing = {**ADDRESS, "full_name": "Firma DOO", "city": "Novi Sad", "postal_code": "21000"}
    response = post_as_guest(cart, body(cart, shop["delivery"], billing_same_as_shipping=False,
                                        billing_address=billing))
    assert response.status_code == 201
    assert response.data["billing_address"]["city"] == "Novi Sad"
    assert response.data["shipping_address"]["city"] == "Beograd"


def test_pickup_needs_billing_but_no_shipping_address(cart, shop):
    response = post_as_guest(cart, body(cart, shop["pickup"], "3980.00", shipping_address=None))
    assert response.status_code == 400 and "billing_address" in response.data

    response = post_as_guest(cart, body(cart, shop["pickup"], "3980.00", shipping_address=None,
                                        billing_same_as_shipping=False, billing_address=ADDRESS))
    assert response.status_code == 201
    assert response.data["shipping_address"] == {}


# --- Input validation (400) ------------------------------------------------------------

@pytest.mark.parametrize("overrides, field", [
    ({"email": None}, "email"),                                       # guests must give an email
    ({"email": "not-an-email"}, "email"),
    ({"phone": None}, "phone"),
    ({"phone": "123"}, "phone"),
    ({"expected_total": None}, "expected_total"),                     # required, as decided
    ({"shipping_address": {**ADDRESS, "city": ""}}, "shipping_address"),
    ({"shipping_address": {**ADDRESS, "country": "XX"}}, "shipping_address"),
    ({"shipping_address": {**ADDRESS, "country": "DE"}}, "shipping_address"),   # we only ship in Serbia
    ({"billing_same_as_shipping": False}, "billing_address"),
    ({"customer_note": "x" * 501}, "customer_note"),
])
def test_invalid_input(cart, shop, overrides, field):
    response = post_as_guest(cart, body(cart, shop["delivery"], **overrides))
    assert response.status_code == 400
    assert field in response.data
    assert not Order.objects.exists()


def test_delivery_without_address_is_400_with_code(cart, shop):
    response = post_as_guest(cart, body(cart, shop["delivery"], shipping_address=None,
                                        billing_same_as_shipping=False, billing_address=ADDRESS))
    assert (response.status_code, response.data["code"]) == (400, "address_required")


# --- Checkout refusals: code + status ---------------------------------------------------------

def test_wrong_token_is_404(cart, shop):
    response = APIClient().post(URL, body(cart, shop["delivery"]), format="json", HTTP_X_CART_TOKEN="wrong")
    assert (response.status_code, response.data["code"]) == (404, "cart_not_found")


def test_price_changed_is_409_with_new_totals_as_strings(cart, shop):
    shop["majica"].price = D("2290.00")
    shop["majica"].save()

    response = post_as_guest(cart, body(cart, shop["delivery"]))

    assert response.status_code == 409
    assert response.data["code"] == "price_changed"
    assert response.data["grand_total"] == "5030.00"                # a string, never a float


def test_out_of_stock_is_409(cart, shop):
    adjust_stock(shop["majica"], 1)
    response = post_as_guest(cart, body(cart, shop["delivery"]))
    assert (response.status_code, response.data["code"]) == (409, "out_of_stock")


def test_inactive_shipping_method_is_400(cart, shop):
    ShippingMethod.objects.filter(pk=shop["delivery"].pk).update(is_active=False)
    response = post_as_guest(cart, body(cart, shop["delivery"]))
    assert (response.status_code, response.data["code"]) == (400, "shipping_method_unavailable")


# --- Throttling ----------------------------------------------------------------------------

def test_checkout_is_throttled(cart, shop):
    client = APIClient()
    statuses = [client.post(URL, body(cart, shop["delivery"]), format="json",
                            HTTP_X_CART_TOKEN=cart.token).status_code for _ in range(31)]   # 30/hour
    assert statuses[-1] == 429