"""
Two "add to cart" clicks arriving at the same moment for the same cart and variant.

Without the cart lock, both would see "not in the cart yet" and both try to insert a row:
the second insert breaks the one-row-per-variant constraint and the customer gets a 500.
With the lock, the second request waits, then finds the first one's row and adds to it.
PostgreSQL only (SQLite ignores row locks).
"""
import threading
from decimal import Decimal

import pytest
from django.db import connection

from cart.models import Cart, CartItem, new_cart_token
from cart.services import add_item
from catalog.models import Product
from catalog.services import create_product

pytestmark = pytest.mark.django_db(transaction=True)


def test_simultaneous_adds_to_same_cart_add_up():
    variant = create_product(
        name="Majica", slug="majica", status=Product.Status.ACTIVE,
        variants=[{"sku": "MAJ-M", "price": Decimal("1990.00"), "stock": 50}],
    ).variants.get()
    cart = Cart.objects.create(token=new_cart_token())

    workers = 8
    barrier = threading.Barrier(workers)
    errors = []

    def click():
        try:
            barrier.wait(timeout=10)
            add_item(cart, variant.pk, 1)
        except Exception as exc:
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=click) for _ in range(workers)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)

    assert errors == []
    item = CartItem.objects.get(cart=cart)
    assert item.quantity == workers
