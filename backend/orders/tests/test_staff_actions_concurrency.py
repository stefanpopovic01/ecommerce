"""
Step 7a: two staff members acting on the same order at the same moment.
"""
import threading
from decimal import Decimal

import pytest
from django.db import connection

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Inventory, Product
from catalog.services import create_product
from orders import services
from orders.models import Order
from orders.services import OrderActionError, place_order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db(transaction=True)

ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


def run_at_once(*functions):
    barrier = threading.Barrier(len(functions))
    results = [None] * len(functions)

    def worker(index, fn):
        try:
            barrier.wait(timeout=10)
            results[index] = fn()
        except Exception as exc:
            results[index] = exc
        finally:
            connection.close()

    threads = [threading.Thread(target=worker, args=(i, fn)) for i, fn in enumerate(functions)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    return results


@pytest.fixture
def setup(make_user):
    variant = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE,
                             variants=[{"sku": "MAJ-M", "price": Decimal("1990.00"), "stock": 10}]).variants.get()
    method = ShippingMethod.objects.create(name="Dostava", price=Decimal("450.00"))
    cart = Cart.objects.create(token=new_cart_token())
    CartItem.objects.create(cart=cart, variant=variant, quantity=2, price_at_add=Decimal("1990.00"))
    order, _ = place_order(cart_id=cart.pk, user=None, cart_token=cart.token, email="kupac@example.com",
                           phone="+381601234567", shipping_method_id=method.pk, shipping_address=ADDRESS,
                           billing_address=ADDRESS, expected_total=Decimal("4430.00"))
    staff = make_user(email="staff@example.com", is_staff=True)
    services.confirm_order(order, by=staff)
    return order, variant, staff


def shelf(variant):
    return Inventory.objects.get(variant=variant).quantity


def test_cancel_and_ship_at_once_only_one_wins(setup):
    """
    Whichever goes first makes the other impossible: shipped can't be cancelled,
    cancelled can't be shipped. (Cancel vs pack would NOT be a conflict: packed → cancelled
    is allowed, so both can legitimately succeed one after the other.)
    """
    order, variant, staff = setup
    services.pack_order(order, by=staff)

    results = run_at_once(
        lambda: services.cancel_order(order, by=staff, reason="Kupac odustao"),
        lambda: services.ship_order(order, by=staff, tracking_number="DE123"),
    )

    errors = [r for r in results if isinstance(r, OrderActionError)]
    assert len(errors) == 1 and errors[0].code == "invalid_transition", results
    order.refresh_from_db()
    # Whichever won, everything else matches it.
    if order.status == "cancelled":
        assert shelf(variant) == 10 and not order.shipments.exists()
    else:
        assert order.status == "shipped"
        assert shelf(variant) == 8 and order.shipments.count() == 1


def test_double_cancel_returns_stock_once(setup):
    order, variant, staff = setup

    results = run_at_once(*[lambda: services.cancel_order(order, by=staff, reason="Odustao") for _ in range(4)])

    assert sum(isinstance(r, OrderActionError) for r in results) == 3, results
    assert shelf(variant) == 10                                    # not 16
    assert order.stock_movements.filter(reason="return").count() == 1