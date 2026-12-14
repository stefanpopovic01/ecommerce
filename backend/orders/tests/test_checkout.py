"""
Step 4: place_order turns a cart into an order, all or nothing.
"""
from decimal import Decimal

import pytest

from cart.models import Cart, CartItem, new_cart_token
from catalog.inventory import adjust_stock
from catalog.models import Inventory, Product, StockMovement
from catalog.services import create_product
from orders.models import Order, OrderEvent, Payment
from cart.services import merge_guest_cart
from orders.services import CheckoutError, place_order, preview_totals
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

D = Decimal
ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def shop():
    majica = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE, variants=[
        {"sku": "MAJ-M", "price": D("1990.00"), "stock": 5, "attributes": {"size": "M"}},
    ]).variants.get()
    duks = create_product(name="Duks", slug="duks", status=Product.Status.ACTIVE, variants=[
        {"sku": "DUKS-L", "price": D("4490.00"), "stock": 1},
    ]).variants.get()
    delivery = ShippingMethod.objects.create(name="Dostava na adresu", price=D("450.00"), free_over=D("5000.00"))
    pickup = ShippingMethod.objects.create(name="Lično preuzimanje", price=D("0.00"), requires_address=False)
    return {"majica": majica, "duks": duks, "delivery": delivery, "pickup": pickup}


def guest_cart(*lines):
    cart = Cart.objects.create(token=new_cart_token())
    for variant, quantity in lines:
        CartItem.objects.create(cart=cart, variant=variant, quantity=quantity, price_at_add=variant.price)
    return cart


def checkout(cart, method, expected_total, user=None, token="use-cart", **overrides):
    data = dict(
        cart_id=cart.pk, user=user, cart_token=cart.token if token == "use-cart" else token,
        email="kupac@example.com", phone="+381601234567", shipping_method_id=method.pk,
        shipping_address=ADDRESS, billing_address=ADDRESS, expected_total=D(expected_total),
    )
    data.update(overrides)
    return place_order(**data)


def stock(variant):
    inv = Inventory.objects.get(variant=variant)
    return inv.quantity, inv.reserved_quantity


# --- The happy path ----------------------------------------------------------------

def test_guest_checkout_creates_complete_order(shop):
    cart = guest_cart((shop["majica"], 2))

    order, created = checkout(cart, shop["delivery"], "4430.00")

    assert created is True
    assert order.user is None and order.email == "kupac@example.com"
    assert (order.status, order.payment_method, order.payment_status) == ("pending", "cod", "unpaid")
    assert (order.subtotal, order.shipping_total, order.grand_total) == (D("3980.00"), D("450.00"), D("4430.00"))
    assert order.tax_total == D("738.33")
    assert order.shipping_method_name == "Dostava na adresu"
    assert order.cart == cart

    item = order.items.get()
    assert (item.product_name, item.sku, item.variant_attributes) == ("Majica", "MAJ-M", {"size": "M"})
    assert (item.unit_price, item.quantity, item.line_total) == (D("1990.00"), 2, D("3980.00"))

    payment = order.payments.get()
    assert (payment.provider, payment.status, payment.amount) == ("cod", "pending", D("4430.00"))
    assert order.events.get().to_value == "pending"

    cart.refresh_from_db()
    assert cart.status == "converted"


def test_stock_leaves_the_shelf_with_two_logged_steps(shop):
    order, _ = checkout(guest_cart((shop["majica"], 2)), shop["delivery"], "4430.00")

    assert stock(shop["majica"]) == (3, 0)                        # 5 - 2 on the shelf, nothing left reserved
    reasons = list(order.stock_movements.order_by("created_at").values_list("reason", "quantity_change",
                                                                             "reserved_change"))
    assert reasons == [("reservation", 0, 2), ("sale", -2, -2)]


def test_customer_checkout_links_account(shop, make_user):
    user = make_user()
    cart = Cart.objects.create(user=user)
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=1, price_at_add=D("1990.00"))

    order, _ = checkout(cart, shop["delivery"], "2440.00", user=user)

    assert order.user == user


def test_free_shipping_and_several_items(shop):
    order, _ = checkout(guest_cart((shop["majica"], 1), (shop["duks"], 1)), shop["delivery"], "6480.00")
    assert order.shipping_total == D("0.00")
    assert order.items.count() == 2
    assert stock(shop["duks"]) == (0, 0)


def test_pickup_drops_shipping_address(shop):
    order, _ = checkout(guest_cart((shop["majica"], 1)), shop["pickup"], "1990.00")
    assert order.shipping_address == {}
    assert order.billing_address == ADDRESS


def test_order_keeps_its_snapshot_after_product_changes(shop):
    order, _ = checkout(guest_cart((shop["majica"], 1)), shop["delivery"], "2440.00")
    shop["majica"].price = D("2490.00")
    shop["majica"].product.name = "Nova majica"
    shop["majica"].save()
    shop["majica"].product.save()

    item = order.items.get()
    assert (item.product_name, item.unit_price) == ("Majica", D("1990.00"))


# --- Double submit -------------------------------------------------------------------

def test_second_checkout_of_same_cart_returns_the_first_order(shop):
    cart = guest_cart((shop["majica"], 2))
    first, created_first = checkout(cart, shop["delivery"], "4430.00")
    second, created_second = checkout(cart, shop["delivery"], "4430.00")

    assert (created_first, created_second) == (True, False)
    assert second == first
    assert Order.objects.count() == 1
    assert stock(shop["majica"]) == (3, 0)                        # stock taken once
    assert StockMovement.objects.filter(order=first).count() == 2


# --- Who can check out which cart ------------------------------------------------------

def test_wrong_guest_token_is_not_found(shop):
    cart = guest_cart((shop["majica"], 1))
    with pytest.raises(CheckoutError) as e:
        checkout(cart, shop["delivery"], "2440.00", token="someone-elses-token")
    assert e.value.code == "cart_not_found"


def test_customer_cannot_check_out_someone_elses_cart(shop, make_user):
    owner, other = make_user(email="a@example.com"), make_user(email="b@example.com")
    cart = Cart.objects.create(user=owner)
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=1, price_at_add=D("1990.00"))
    with pytest.raises(CheckoutError) as e:
        checkout(cart, shop["delivery"], "2440.00", user=other)
    assert e.value.code == "cart_not_found"


def test_guest_cannot_check_out_a_customers_cart_by_id(shop, make_user):
    cart = Cart.objects.create(user=make_user())
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=1, price_at_add=D("1990.00"))
    with pytest.raises(CheckoutError):
        checkout(cart, shop["delivery"], "2440.00", token=None)


# --- Refusals leave everything untouched -------------------------------------------------

def assert_nothing_happened(cart, variant, before):
    cart.refresh_from_db()
    assert cart.status == "active"
    assert not Order.objects.exists()
    assert not Payment.objects.exists() and not OrderEvent.objects.exists()
    assert stock(variant) == before


def test_out_of_stock_refused_and_nothing_changes(shop):
    cart = guest_cart((shop["majica"], 1), (shop["duks"], 1))
    adjust_stock(shop["duks"], 0)                                 # sold elsewhere after it was added
    before = stock(shop["majica"])

    with pytest.raises(CheckoutError) as e:
        checkout(cart, shop["delivery"], "6480.00")

    assert e.value.code == "out_of_stock"
    assert_nothing_happened(cart, shop["majica"], before)          # majica untouched too: all or nothing


def test_price_changed_refused_with_new_totals(shop):
    cart = guest_cart((shop["majica"], 2))
    shop["majica"].price = D("2290.00")
    shop["majica"].save()

    with pytest.raises(CheckoutError) as e:
        checkout(cart, shop["delivery"], "4430.00")                # what the customer saw

    assert e.value.code == "price_changed"
    assert e.value.details["grand_total"] == D("5030.00")          # 2 × 2290 + 450 shipping
    assert_nothing_happened(cart, shop["majica"], (5, 0))


@pytest.mark.parametrize("make_problem, code", [
    (lambda shop: shop["majica"].product.__class__.objects.filter(pk=shop["majica"].product_id)
     .update(status="archived"), "unavailable"),
    (lambda shop: shop["majica"].__class__.objects.filter(pk=shop["majica"].pk).update(is_active=False),
     "unavailable"),
    (lambda shop: ShippingMethod.objects.filter(pk=shop["delivery"].pk).update(is_active=False),
     "shipping_method_unavailable"),
])
def test_things_that_changed_since_the_cart_are_refused(shop, make_problem, code):
    cart = guest_cart((shop["majica"], 1))
    make_problem(shop)
    with pytest.raises(CheckoutError) as e:
        checkout(cart, shop["delivery"], "2440.00")
    assert e.value.code == code
    assert_nothing_happened(cart, shop["majica"], (5, 0))


def test_empty_cart_refused(shop):
    with pytest.raises(CheckoutError) as e:
        checkout(guest_cart(), shop["delivery"], "450.00")
    assert e.value.code == "cart_empty"


def test_delivery_without_address_refused(shop):
    with pytest.raises(CheckoutError) as e:
        checkout(guest_cart((shop["majica"], 1)), shop["delivery"], "2440.00", shipping_address={})
    assert e.value.code == "address_required"


def test_billing_address_required(shop):
    """The API fills billing from shipping when asked; the service still refuses an order without one."""
    with pytest.raises(CheckoutError) as e:
        checkout(guest_cart((shop["majica"], 1)), shop["delivery"], "2440.00", billing_address={})
    assert e.value.code == "address_required"
    assert not Order.objects.exists()


def test_guest_cart_merged_into_an_account_is_refused(shop, make_user):
    """Checkout left open in another tab after logging in: the guest cart is converted but has no
    order. It must be refused, not ordered a second time next to the customer's own cart."""
    cart = guest_cart((shop["majica"], 1))
    merge_guest_cart(cart, make_user())

    with pytest.raises(CheckoutError) as e:
        checkout(cart, shop["delivery"], "2440.00")

    assert e.value.code == "cart_not_active"
    assert not Order.objects.exists()
    assert stock(shop["majica"]) == (5, 0)


def test_preview_of_a_cart_no_longer_active_is_refused(shop):
    cart = guest_cart((shop["majica"], 1))
    checkout(cart, shop["delivery"], "2440.00")                      # ordered in another tab

    with pytest.raises(CheckoutError) as e:
        preview_totals(cart_id=cart.pk, user=None, cart_token=cart.token, shipping_method_id=shop["delivery"].pk)
    assert e.value.code == "cart_not_active"


def test_abandoned_cart_refused(shop):
    cart = guest_cart((shop["majica"], 1))
    Cart.objects.filter(pk=cart.pk).update(status="abandoned")
    with pytest.raises(CheckoutError) as e:
        checkout(cart, shop["delivery"], "2440.00")
    assert e.value.code == "cart_not_active"