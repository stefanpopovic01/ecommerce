"""
Step 4: checkouts arriving at the same moment, in real parallel threads against Postgres.
transaction=True: each thread needs to see the others' commits, which the normal
test transaction (rolled back at the end) would hide.
"""
import threading
from decimal import Decimal

import pytest
from django.db import connection

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Inventory, Product
from catalog.services import create_product
from orders.models import Order
from orders.services import CheckoutError, place_order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db(transaction=True)

ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


def run_at_once(*functions):
    """Start every function at the same instant; collect what each returned or raised."""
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


def make_variant(sku, price, stock):
    return create_product(name=sku, slug=sku.lower(), status=Product.Status.ACTIVE,
                          variants=[{"sku": sku, "price": Decimal(price), "stock": stock}]).variants.get()


def guest_cart(*lines):
    cart = Cart.objects.create(token=new_cart_token())
    for variant, quantity in lines:
        CartItem.objects.create(cart=cart, variant=variant, quantity=quantity, price_at_add=variant.price)
    return cart


def checkout_fn(cart, method, total):
    return lambda: place_order(
        cart_id=cart.pk, user=None, cart_token=cart.token, email="kupac@example.com", phone="+381601234567",
        shipping_method_id=method.pk, shipping_address=ADDRESS, billing_address=ADDRESS,
        expected_total=Decimal(total),
    )


def test_last_item_is_sold_only_once():
    variant = make_variant("DUKS-L", "4490.00", stock=1)
    method = ShippingMethod.objects.create(name="Dostava", price=Decimal("450.00"))
    carts = [guest_cart((variant, 1)) for _ in range(6)]           # six customers, one hoodie

    results = run_at_once(*[checkout_fn(cart, method, "4940.00") for cart in carts])

    orders = [r for r in results if isinstance(r, tuple)]
    refused = [r for r in results if isinstance(r, CheckoutError)]
    assert len(orders) == 1 and len(refused) == 5, results
    assert all(r.code == "out_of_stock" for r in refused)
    inv = Inventory.objects.get(variant=variant)
    assert (inv.quantity, inv.reserved_quantity) == (0, 0)
    assert Order.objects.count() == 1


def test_double_submit_makes_one_order_and_both_get_it():
    variant = make_variant("MAJ-M", "1990.00", stock=10)
    method = ShippingMethod.objects.create(name="Dostava", price=Decimal("450.00"))
    cart = guest_cart((variant, 2))

    results = run_at_once(*[checkout_fn(cart, method, "4430.00") for _ in range(4)])   # 4 clicks at once

    assert all(isinstance(r, tuple) for r in results), results
    assert len({order.pk for order, _ in results}) == 1               # everyone got the same order
    assert sorted(created for _, created in results) == [False, False, False, True]
    assert Inventory.objects.get(variant=variant).quantity == 8      # stock taken once


def test_opposite_carts_do_not_deadlock():
    a = make_variant("A-1", "1000.00", stock=50)
    b = make_variant("B-1", "1000.00", stock=50)
    method = ShippingMethod.objects.create(name="Dostava", price=Decimal("450.00"))
    # Half the carts list A then B, half B then A: unsorted locking would deadlock here.
    carts = [guest_cart((a, 1), (b, 1)) if i % 2 else guest_cart((b, 1), (a, 1)) for i in range(8)]

    results = run_at_once(*[checkout_fn(cart, method, "2450.00") for cart in carts])

    assert all(isinstance(r, tuple) and r[1] for r in results), results
    assert Inventory.objects.get(variant=a).quantity == 42
    assert Inventory.objects.get(variant=b).quantity == 42