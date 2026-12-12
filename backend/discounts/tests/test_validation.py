"""
Discounts step 2: can this code be used right now?
"""
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from discounts.models import DiscountCode, DiscountUsage
from discounts.services import DiscountError, check_code, find_code, times_used
from orders.models import Order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

D = Decimal
ADDRESS = {"full_name": "Marko", "line1": "Ulica 1", "city": "Beograd", "postal_code": "11000", "country": "RS"}


def code(**fields):
    data = {"code": "ZIMA10", "type": "percentage", "value": D("10")}
    data.update(fields)
    return DiscountCode.objects.create(**data)


def use(discount, email="kupac@example.com", status="pending"):
    """Record a use of the code on a fresh order in this status."""
    method = ShippingMethod.objects.get_or_create(name="Dostava", defaults={"price": D("450.00")})[0]
    order = Order.objects.create(
        order_number=f"SR-{Order.objects.count():06d}", email=email, phone="+381601234567", status=status,
        subtotal=D("2000.00"), discount_total=D("200.00"), shipping_total=D("450.00"), grand_total=D("2250.00"),
        tax_rate=D("20.00"), tax_total=D("375.00"), shipping_address=ADDRESS, billing_address=ADDRESS,
        shipping_method=method, shipping_method_name="Dostava", discount_code=discount.code,
    )
    DiscountUsage.objects.create(discount_code=discount, order=order, email=email.lower())


def refusal(discount, subtotal=D("3000.00"), email="kupac@example.com"):
    """The error code check_code raises, or None if the code is usable."""
    try:
        check_code(discount, subtotal=subtotal, email=email)
    except DiscountError as error:
        return error.code
    return None


# --- Finding the code ----------------------------------------------------------------

def test_found_in_any_case_and_with_spaces():
    zima = code()
    assert find_code(" zima10 ") == zima


def test_unknown_code():
    with pytest.raises(DiscountError) as e:
        find_code("NEPOSTOJI")
    assert e.value.code == "discount_not_found"


def test_empty_input_is_not_found():
    with pytest.raises(DiscountError):
        find_code("")


# --- The rules --------------------------------------------------------------------------

def test_plain_code_is_usable():
    assert refusal(code()) is None


def test_inactive():
    assert refusal(code(is_active=False)) == "discount_inactive"


def test_dates():
    now = timezone.now()
    assert refusal(code(code="A", starts_at=now + timedelta(hours=1))) == "discount_not_started"
    assert refusal(code(code="B", ends_at=now - timedelta(seconds=1))) == "discount_expired"
    assert refusal(code(code="C", starts_at=now - timedelta(days=1), ends_at=now + timedelta(days=1))) is None


@pytest.mark.parametrize("subtotal, result", [
    (D("4999.99"), "discount_min_order"),
    (D("5000.00"), None),                                            # "at least" includes equal
])
def test_minimum_order(subtotal, result):
    assert refusal(code(min_order_amount=D("5000.00")), subtotal=subtotal) == result


def test_min_order_error_says_how_much():
    with pytest.raises(DiscountError) as e:
        check_code(code(min_order_amount=D("5000.00")), subtotal=D("100.00"), email="a@b.rs")
    assert e.value.details["min_order_amount"] == D("5000.00")


# --- Usage limits ------------------------------------------------------------------------

def test_total_limit():
    limited = code(usage_limit=2)
    use(limited, "a@example.com")
    assert refusal(limited) is None
    use(limited, "b@example.com")
    assert refusal(limited) == "discount_used_up"


def test_cancelled_orders_give_the_use_back():
    limited = code(usage_limit=1)
    use(limited, status="cancelled")
    assert times_used(limited) == 0
    assert refusal(limited) is None


def test_returned_orders_still_count():
    limited = code(usage_limit=1)
    use(limited, status="returned")
    assert refusal(limited) == "discount_used_up"


def test_per_email_limit_ignores_case():
    once = code(usage_limit_per_email=1)
    use(once, "marko@example.com")
    assert refusal(once, email="MARKO@example.com ") == "discount_already_used"
    assert refusal(once, email="ana@example.com") is None              # someone else may still use it


def test_unlimited_code():
    unlimited = code()
    for i in range(5):
        use(unlimited, f"{i}@example.com")
    assert refusal(unlimited) is None


def test_cheap_checks_come_before_counting(django_assert_num_queries):
    expired = code(ends_at=timezone.now() - timedelta(days=1), usage_limit=5, usage_limit_per_email=1)
    with django_assert_num_queries(0):                                  # refused without touching the database
        assert refusal(expired) == "discount_expired"