"""
Step 3: order totals. Pure math, so no database: notice there is no django_db mark here.
"""
from decimal import Decimal

import pytest
from django.test import override_settings

from discounts.models import DiscountCode
from orders.services import calculate_totals, money
from shipping.models import ShippingMethod

D = Decimal

# Unsaved model instances: price_for() only does math, it never touches the database.
ADDRESS_DELIVERY = ShippingMethod(name="Dostava", price=D("450.00"), free_over=D("5000.00"))
PICKUP = ShippingMethod(name="Lično preuzimanje", price=D("0.00"), requires_address=False)


def test_simple_order():
    t = calculate_totals([(D("1990.00"), 2)], ADDRESS_DELIVERY)
    assert (t.subtotal, t.shipping_total, t.grand_total) == (D("3980.00"), D("450.00"), D("4430.00"))
    assert t.discount_total == D("0.00")
    assert (t.tax_rate, t.tax_total) == (D("20.00"), D("738.33"))   # 4430 × 20 / 120 = 738.333...


def test_several_lines():
    t = calculate_totals([(D("1990.00"), 1), (D("4490.00"), 1), (D("990.00"), 3)], ADDRESS_DELIVERY)
    assert t.subtotal == D("9450.00")
    assert t.shipping_total == D("0.00")                           # over the threshold
    assert t.grand_total == D("9450.00")


@pytest.mark.parametrize("price, shipping", [
    (D("4999.99"), D("450.00")),
    (D("5000.00"), D("0.00")),                                     # at least 5000 = free
])
def test_free_shipping_threshold(price, shipping):
    assert calculate_totals([(price, 1)], ADDRESS_DELIVERY).shipping_total == shipping


def test_pickup_has_no_shipping():
    t = calculate_totals([(D("1990.00"), 1)], PICKUP)
    assert (t.shipping_total, t.grand_total, t.tax_total) == (D("0.00"), D("1990.00"), D("331.67"))


def test_pdv_is_inside_the_total_not_added():
    t = calculate_totals([(D("250.00"), 1)], PICKUP)               # the coffee: you pay 250
    assert t.grand_total == D("250.00")
    assert t.tax_total == D("41.67")
    assert t.grand_total - t.tax_total == D("208.33")              # price without PDV


# --- Rounding ---------------------------------------------------------------------

def test_money_rounds_halves_up():
    assert money(D("2.345")) == D("2.35")
    assert money(D("2.355")) == D("2.36")
    assert money(D("200.005")) == D("200.01")
    assert round(D("2.345"), 2) == D("2.34")                       # Python's default would give this


def test_pdv_half_para_rounds_up():
    t = calculate_totals([(D("1200.03"), 1)], PICKUP)              # 1200.03 / 6 = 200.005
    assert t.tax_total == D("200.01")


def test_floats_are_refused():
    assert 0.1 + 0.2 != 0.3                                        # why: floats can't store 0.1 exactly
    with pytest.raises(TypeError):
        calculate_totals([(1990.0, 1)], PICKUP)


# --- Discounts --------------------------------------------------------------------------
# Unsaved codes again: calculate_totals only reads type and value.

def percent(value):
    return DiscountCode(code="P", type="percentage", value=D(value))


def fixed(value):
    return DiscountCode(code="F", type="fixed_amount", value=D(value))


FREE_SHIPPING = DiscountCode(code="FS", type="free_shipping", value=D("0"))


def test_percentage_off_the_items_not_shipping():
    t = calculate_totals([(D("1990.00"), 2)], ADDRESS_DELIVERY, discount=percent("10"))
    assert t.discount_total == D("398.00")                         # 10% of 3980, shipping untouched
    assert t.grand_total == D("3980.00") - D("398.00") + D("450.00")
    assert t.tax_total == money(t.grand_total * 20 / 120)


def test_percentage_rounds_half_up():
    t = calculate_totals([(D("1234.55"), 1)], PICKUP, discount=percent("15"))
    assert t.discount_total == D("185.18")                         # 185.1825 → 185.18


def test_fixed_amount():
    t = calculate_totals([(D("1990.00"), 1)], ADDRESS_DELIVERY, discount=fixed("500"))
    assert (t.discount_total, t.grand_total) == (D("500.00"), D("1940.00"))


def test_fixed_amount_bigger_than_subtotal_is_capped():
    t = calculate_totals([(D("1000.00"), 1)], ADDRESS_DELIVERY, discount=fixed("5000"))
    assert t.discount_total == D("1000.00")
    assert t.grand_total == D("450.00")                            # only shipping left


def test_free_shipping_code():
    t = calculate_totals([(D("1990.00"), 1)], ADDRESS_DELIVERY, discount=FREE_SHIPPING)
    assert (t.discount_total, t.shipping_total, t.grand_total) == (D("0.00"), D("0.00"), D("1990.00"))


def test_discount_can_lose_free_shipping():
    t = calculate_totals([(D("5200.00"), 1)], ADDRESS_DELIVERY, discount=percent("10"))
    assert t.shipping_total == D("450.00")                         # 4680 after discount is under 5000


def test_no_discount_is_zero():
    assert calculate_totals([(D("1990.00"), 1)], PICKUP).discount_total == D("0.00")


# --- Settings and bad input ---------------------------------------------------------------

@override_settings(PDV_RATE="10")
def test_rate_comes_from_settings():
    t = calculate_totals([(D("1100.00"), 1)], PICKUP)
    assert (t.tax_rate, t.tax_total) == (D("10"), D("100.00"))


@pytest.mark.parametrize("lines", [
    [],
    [(D("1990.00"), 0)],
    [(D("1990.00"), -1)],
    [(D("-1.00"), 1)],
    [(D("1990.00"), 1.5)],
])
def test_bad_input_is_refused(lines):
    with pytest.raises(ValueError):
        calculate_totals(lines, PICKUP)


def test_totals_satisfy_the_database_checks():
    """The same rules as the CHECK constraints in step 1, so checkout can never trip them."""
    t = calculate_totals([(D("1234.56"), 3), (D("99.99"), 7)], ADDRESS_DELIVERY, discount=percent("12.5"))
    assert t.grand_total == t.subtotal - t.discount_total + t.shipping_total
    assert D("0") <= t.discount_total <= t.subtotal
    assert D("0") <= t.tax_total <= t.grand_total