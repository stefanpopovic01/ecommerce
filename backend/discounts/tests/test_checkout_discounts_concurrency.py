"""
Discounts step 3: two customers taking the last use of a code at the same moment.
"""
import threading
from decimal import Decimal

import pytest
from django.db import connection

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Product
from catalog.services import create_product
from discounts.models import DiscountCode, DiscountUsage
from orders.models import Order
from orders.services import CheckoutError, place_order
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


def test_last_use_of_a_code_is_taken_only_once():
    variant = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE,
                             variants=[{"sku": "MAJ-M", "price": Decimal("1990.00"), "stock": 50}]).variants.get()
    method = ShippingMethod.objects.create(name="Dostava", price=Decimal("450.00"))
    DiscountCode.objects.create(code="JEDNOM", type="fixed_amount", value=Decimal("500"), usage_limit=1)

    def checkout(i):
        cart = Cart.objects.create(token=new_cart_token())
        CartItem.objects.create(cart=cart, variant=variant, quantity=1, price_at_add=Decimal("1990.00"))
        return lambda: place_order(
            cart_id=cart.pk, user=None, cart_token=cart.token, email=f"kupac{i}@example.com",
            phone="+381601234567", shipping_method_id=method.pk, shipping_address=ADDRESS,
            billing_address=ADDRESS, expected_total=Decimal("1940.00"), discount_code="JEDNOM",
        )

    results = run_at_once(*[checkout(i) for i in range(6)])               # six customers, one use left

    orders = [r for r in results if isinstance(r, tuple)]
    refused = [r for r in results if isinstance(r, CheckoutError)]
    assert len(orders) == 1 and len(refused) == 5, results
    assert all(r.code == "discount_used_up" for r in refused)
    assert DiscountUsage.objects.count() == 1 and Order.objects.count() == 1