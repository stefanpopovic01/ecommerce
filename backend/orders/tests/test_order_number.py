"""
Step 2: random order numbers, and what happens when one is already taken.
"""
import re
from decimal import Decimal

import pytest
from django.db import IntegrityError
from django.test import override_settings

from orders import services
from orders.models import Order
from orders.services import ORDER_NUMBER_ALPHABET, create_order_with_number, generate_order_number
from shipping.models import ShippingMethod

ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def fields(db):
    shipping = ShippingMethod.objects.create(name="Dostava na adresu", price=Decimal("450.00"))
    return dict(
        email="kupac@example.com", phone="+381601234567",
        subtotal=Decimal("1990.00"), shipping_total=Decimal("450.00"), grand_total=Decimal("2440.00"),
        tax_rate=Decimal("20.00"), tax_total=Decimal("406.67"),
        shipping_address=ADDRESS, billing_address=ADDRESS,
        shipping_method=shipping, shipping_method_name=shipping.name,
    )


def numbers(*values):
    """Make generate_order_number return these values, in order."""
    values = iter(values)
    return lambda: next(values)


# --- The format ----------------------------------------------------------------

def test_format():
    assert re.fullmatch(r"SR-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}", generate_order_number())


def test_never_uses_look_alike_characters():
    seen = set("".join(generate_order_number()[3:] for _ in range(2000)))
    assert not seen & set("01OIL")
    assert seen <= set(ORDER_NUMBER_ALPHABET)


def test_numbers_are_not_sequential_or_repeated():
    assert len({generate_order_number() for _ in range(1000)}) == 1000


@override_settings(ORDER_NUMBER_PREFIX="MB")
def test_prefix_comes_from_settings():
    assert generate_order_number().startswith("MB-")


# --- Creating an order with a number --------------------------------------------------

def test_creates_order_with_number(fields):
    order = create_order_with_number(**fields)
    assert re.fullmatch(r"SR-\w{6}", order.order_number)


def test_taken_number_is_retried(fields, monkeypatch):
    Order.objects.create(order_number="SR-AAAAAA", **fields)
    monkeypatch.setattr(services, "generate_order_number", numbers("SR-AAAAAA", "SR-AAAAAA", "SR-BBBBBB"))

    order = create_order_with_number(**fields)

    assert order.order_number == "SR-BBBBBB"
    # The collisions only rolled back their own savepoints: the surrounding transaction still works.
    assert Order.objects.count() == 2


def test_gives_up_after_too_many_collisions(fields, monkeypatch):
    Order.objects.create(order_number="SR-AAAAAA", **fields)
    monkeypatch.setattr(services, "generate_order_number", lambda: "SR-AAAAAA")
    with pytest.raises(RuntimeError):
        create_order_with_number(**fields)
    assert Order.objects.count() == 1


def test_other_database_errors_are_not_retried(fields, monkeypatch):
    calls = []
    monkeypatch.setattr(services, "generate_order_number", lambda: calls.append(1) or f"SR-{len(calls):06d}")
    fields["grand_total"] = Decimal("1.00")         # breaks order_grand_total_adds_up
    with pytest.raises(IntegrityError):
        create_order_with_number(**fields)
    assert len(calls) == 1                          # failed once, no pointless retries