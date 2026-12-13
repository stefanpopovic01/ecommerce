"""
Step 6: customers and guests seeing their orders.
"""
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Product
from catalog.services import create_product
from orders.serializers import mask_email
from orders.services import make_guest_token, place_order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def no_open_order_limit(settings):
    """These tests place many orders for one customer (one phone number); the limit is tested in test_fake_orders.py."""
    settings.CHECKOUT_MAX_OPEN_ORDERS = 100

D = Decimal
ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def shop():
    majica = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE, variants=[
        {"sku": "MAJ-M", "price": D("1990.00"), "stock": 50},
    ]).variants.get()
    delivery = ShippingMethod.objects.create(name="Dostava na adresu", price=D("450.00"), free_over=D("5000.00"))
    return {"majica": majica, "delivery": delivery}


@pytest.fixture
def order_for(shop):
    """order_for(user) / order_for(None) -> a placed order (1 × majica + shipping = 2440)."""
    def _order(user, quantity=1, email="kupac@example.com"):
        cart = Cart.objects.create(user=user) if user else Cart.objects.create(token=new_cart_token())
        CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=quantity, price_at_add=D("1990.00"))
        total = D("1990.00") * quantity + (0 if D("1990.00") * quantity >= 5000 else D("450.00"))
        order, _ = place_order(cart_id=cart.pk, user=user, cart_token=cart.token, email=email,
                               phone="+381601234567", shipping_method_id=shop["delivery"].pk,
                               shipping_address=ADDRESS, billing_address=ADDRESS, expected_total=total)
        return order
    return _order


# --- My orders ------------------------------------------------------------------------

def test_list_shows_only_own_orders_newest_first(make_user, client_for, order_for):
    me, other = make_user(email="me@example.com"), make_user(email="other@example.com")
    older, newer = order_for(me), order_for(me, quantity=3)
    order_for(other)
    order_for(None)

    response = client_for(me).get("/api/orders/")

    assert response.status_code == 200
    rows = response.data["results"]                                  # paginated like other lists
    assert [r["order_number"] for r in rows] == [newer.order_number, older.order_number]
    assert rows[0]["item_count"] == 3
    assert rows[0]["grand_total"] == "5970.00"                       # 3 × 1990, free shipping


def test_list_requires_login(order_for):
    assert APIClient().get("/api/orders/").status_code == 401


def test_list_query_count(make_user, client_for, order_for, django_assert_num_queries):
    me = make_user()
    for _ in range(4):
        order_for(me)
    client = client_for(me)
    # JWT user lookup + count (pagination) + orders + their items: no N+1 however many orders
    with django_assert_num_queries(4):
        client.get("/api/orders/")


def test_detail_of_own_order(make_user, client_for, order_for):
    me = make_user()
    order = order_for(me)

    response = client_for(me).get(f"/api/orders/{order.order_number}/")

    assert response.status_code == 200
    assert response.data["phone"] == "+381601234567"                 # it's their own order: everything
    assert response.data["items"][0]["sku"] == "MAJ-M"


def test_detail_of_someone_elses_order_is_404(make_user, client_for, order_for):
    me, other = make_user(email="me@example.com"), make_user(email="other@example.com")
    theirs, guests = order_for(other), order_for(None)
    client = client_for(me)
    assert client.get(f"/api/orders/{theirs.order_number}/").status_code == 404
    assert client.get(f"/api/orders/{guests.order_number}/").status_code == 404


# --- Guest link -------------------------------------------------------------------------

def guest_order(token):
    return APIClient().get("/api/orders/guest/", HTTP_X_ORDER_TOKEN=token)


def test_guest_link_shows_order_without_contact_details(order_for):
    order = order_for(None, email="marko@gmail.com")

    response = guest_order(make_guest_token(order))

    assert response.status_code == 200
    assert response["Cache-Control"] == "no-store"
    assert response.data["order_number"] == order.order_number
    assert response.data["email"] == "m***@gmail.com"
    assert "phone" not in response.data
    assert response.data["shipping_address"]["city"] == "Beograd"   # where it's going: yes
    assert response.data["items"][0]["sku"] == "MAJ-M"


def test_tampered_garbage_or_missing_token_is_404(order_for):
    token = make_guest_token(order_for(None))
    assert guest_order(f"{token[:-1]}x").status_code == 404
    assert guest_order("not-a-token").status_code == 404
    assert APIClient().get("/api/orders/guest/").status_code == 404        # no header at all


def test_token_in_the_url_path_is_no_longer_accepted(order_for):
    token = make_guest_token(order_for(None))
    assert APIClient().get(f"/api/orders/guest/{token}/").status_code == 404


def test_token_signed_for_something_else_is_refused(order_for):
    from django.core import signing
    order = order_for(None)
    other_purpose = signing.dumps(str(order.pk), salt="something-else")   # same id, different salt
    assert guest_order(other_purpose).status_code == 404


def test_guest_link_never_opens_a_customers_order(make_user, order_for):
    order = order_for(make_user())
    assert guest_order(make_guest_token(order)).status_code == 404


def test_guest_link_ignores_a_broken_login(order_for):
    token = make_guest_token(order_for(None))
    response = APIClient().get("/api/orders/guest/", HTTP_X_ORDER_TOKEN=token, HTTP_AUTHORIZATION="Bearer expired.garbage")
    assert response.status_code == 200


# --- The token comes back from checkout ------------------------------------------------------

def checkout_body(cart, shop, total):
    return {"cart_id": str(cart.pk), "email": "kupac@example.com", "phone": "060 1234567",
            "shipping_method": str(shop["delivery"].pk), "shipping_address": ADDRESS, "expected_total": total}


def test_guest_checkout_returns_a_working_token(shop):
    cart = Cart.objects.create(token=new_cart_token())
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=1, price_at_add=D("1990.00"))

    response = APIClient().post("/api/checkout/", checkout_body(cart, shop, "2440.00"), format="json",
                                HTTP_X_CART_TOKEN=cart.token)

    token = response.data["guest_token"]
    assert guest_order(token).data["order_number"] == response.data["order_number"]


def test_customer_checkout_has_no_guest_token(shop, make_user, client_for):
    user = make_user()
    cart = Cart.objects.create(user=user)
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=1, price_at_add=D("1990.00"))

    response = client_for(user).post("/api/checkout/", checkout_body(cart, shop, "2440.00"), format="json")

    assert response.status_code == 201
    assert response.data["guest_token"] is None


def test_mask_email():
    assert mask_email("marko@gmail.com") == "m***@gmail.com"
    assert mask_email("a@b.rs") == "a***@b.rs"