"""
Step 1: the database refuses orders that don't add up, whatever code tries to save them.
"""
from decimal import Decimal

import pytest
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError

from catalog.models import Product, StockMovement
from catalog.services import create_product
from orders.models import Order, OrderItem, Payment, Shipment
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def shipping():
    return ShippingMethod.objects.create(name="Dostava na adresu", price=Decimal("450.00"))


@pytest.fixture
def variant():
    return create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE,
                          variants=[{"sku": "MAJ-M", "price": Decimal("1990.00"), "stock": 5}]).variants.get()


def make_order(shipping, number="SR-AAAAAA", **overrides):
    """A valid order: 2 × 1990 + 450 shipping = 4430, of which PDV 20% = 738.33."""
    data = dict(
        order_number=number, email="kupac@example.com", phone="+381601234567",
        subtotal=Decimal("3980.00"), shipping_total=Decimal("450.00"), grand_total=Decimal("4430.00"),
        tax_rate=Decimal("20.00"), tax_total=Decimal("738.33"),
        shipping_address=ADDRESS, billing_address=ADDRESS,
        shipping_method=shipping, shipping_method_name=shipping.name,
    )
    data.update(overrides)
    return Order.objects.create(**data)


def refused(fn):
    """True if the database refused the write. atomic() keeps the test's transaction usable afterwards."""
    try:
        with transaction.atomic():
            fn()
    except IntegrityError:
        return True
    return False


# --- A valid order saves ------------------------------------------------------

def test_valid_order_saves_with_defaults(shipping):
    order = make_order(shipping)
    assert (order.status, order.payment_method, order.payment_status) == ("pending", "cod", "unpaid")
    assert order.user is None                  # guest checkout
    assert order.currency == "RSD"


def test_pickup_order_has_empty_shipping_address(shipping):
    order = make_order(shipping, shipping_address={}, shipping_total=Decimal("0"), grand_total=Decimal("3980.00"),
                       tax_total=Decimal("663.33"))
    assert order.shipping_address == {}


# --- Totals must add up -----------------------------------------------------------

@pytest.mark.parametrize("overrides", [
    {"grand_total": Decimal("4429.99")},                                        # off by one para
    {"grand_total": Decimal("3980.00")},                                        # shipping forgotten
    {"discount_total": Decimal("500.00")},                                      # discount not subtracted
    {"discount_total": Decimal("5000.00"), "grand_total": Decimal("-570.00")},  # discount above subtotal
    {"subtotal": Decimal("-1.00"), "grand_total": Decimal("449.00")},
    {"tax_total": Decimal("5000.00")},                                          # PDV can't exceed the total
    {"tax_total": Decimal("-1.00")},
])
def test_order_totals_that_dont_add_up_are_refused(shipping, overrides):
    assert refused(lambda: make_order(shipping, **overrides))


def test_discount_that_adds_up_is_fine(shipping):
    make_order(shipping, discount_total=Decimal("398.00"), grand_total=Decimal("4032.00"),
               tax_total=Decimal("672.00"))


def test_order_number_is_unique(shipping):
    make_order(shipping)
    assert refused(lambda: make_order(shipping))


# --- Items --------------------------------------------------------------------------

def make_item(order, variant, **overrides):
    data = dict(order=order, variant=variant, product_name="Majica", sku=variant.sku,
                variant_attributes={"size": "M"}, unit_price=Decimal("1990.00"), quantity=2,
                line_total=Decimal("3980.00"))
    data.update(overrides)
    return OrderItem.objects.create(**data)


def test_valid_item(shipping, variant):
    item = make_item(make_order(shipping), variant)
    assert item.order.items.get() == item


@pytest.mark.parametrize("overrides", [
    {"line_total": Decimal("1990.00")},                               # quantity ignored
    {"quantity": 0, "line_total": Decimal("0")},
    {"unit_price": Decimal("-1.00"), "line_total": Decimal("-2.00")},
])
def test_bad_items_are_refused(shipping, variant, overrides):
    order = make_order(shipping)
    assert refused(lambda: make_item(order, variant, **overrides))


# --- What can't be deleted ------------------------------------------------------------

def test_variant_with_orders_cannot_be_deleted(shipping, variant):
    make_item(make_order(shipping), variant)
    with pytest.raises(ProtectedError):
        variant.delete()


def test_shipping_method_with_orders_cannot_be_deleted(shipping):
    make_order(shipping)
    with pytest.raises(ProtectedError):
        shipping.delete()


def test_order_with_stock_movements_cannot_be_deleted(shipping, variant):
    order = make_order(shipping)
    StockMovement.objects.create(variant=variant, quantity_change=-2, quantity_after=3, reserved_after=0,
                                 reason="sale", order=order)
    with pytest.raises(ProtectedError):
        order.delete()


def test_deleting_customer_keeps_order(shipping, make_user):
    user = make_user()
    order = make_order(shipping, user=user)
    user.delete()
    order.refresh_from_db()
    assert order.user is None and order.email == "kupac@example.com"


# --- Payments and shipments --------------------------------------------------------------

def test_cod_payments_without_charge_id_dont_collide(shipping):
    a, b = make_order(shipping, "SR-AAAAAA"), make_order(shipping, "SR-BBBBBB")
    Payment.objects.create(order=a, provider="cod", amount=a.grand_total)
    Payment.objects.create(order=b, provider="cod", amount=b.grand_total)   # both have charge_id ""
    assert Payment.objects.values("idempotency_key").distinct().count() == 2


def test_same_gateway_charge_twice_is_refused(shipping):
    order = make_order(shipping)
    Payment.objects.create(order=order, provider="stripe", provider_charge_id="pi_123", amount=order.grand_total)
    assert refused(lambda: Payment.objects.create(order=order, provider="stripe", provider_charge_id="pi_123",
                                                  amount=order.grand_total))


def test_shipments_without_tracking_dont_collide_but_same_tracking_does(shipping):
    a, b = make_order(shipping, "SR-AAAAAA"), make_order(shipping, "SR-BBBBBB")
    Shipment.objects.create(order=a, courier="manual")
    Shipment.objects.create(order=b, courier="manual")                      # both tracking ""
    Shipment.objects.create(order=a, courier="manual", tracking_number="DE123")
    assert refused(lambda: Shipment.objects.create(order=b, courier="manual", tracking_number="DE123"))