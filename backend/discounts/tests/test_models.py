"""
Discounts step 1: what the database refuses.
"""
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.utils import timezone

from discounts.models import DiscountCode, DiscountUsage
from orders.models import Order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

D = Decimal
P, F, FS = DiscountCode.Type.PERCENTAGE, DiscountCode.Type.FIXED_AMOUNT, DiscountCode.Type.FREE_SHIPPING


def refused(**fields):
    try:
        with transaction.atomic():
            DiscountCode.objects.create(**fields)
    except IntegrityError:
        return True
    return False


def test_code_is_stored_uppercase_and_trimmed():
    code = DiscountCode.objects.create(code="  zima10 ", type=P, value=D("10"))
    assert code.code == "ZIMA10"


def test_same_code_in_other_case_is_a_duplicate():
    DiscountCode.objects.create(code="ZIMA10", type=P, value=D("10"))
    assert refused(code="zima10", type=P, value=D("10"))


def test_lowercase_written_past_save_is_refused():
    code = DiscountCode.objects.create(code="ZIMA10", type=P, value=D("10"))
    with pytest.raises(IntegrityError), transaction.atomic():
        DiscountCode.objects.filter(pk=code.pk).update(code="zima10")   # update() skips save()


@pytest.mark.parametrize("type, value, ok", [
    (P, D("10"), True), (P, D("100"), True), (P, D("0"), False), (P, D("101"), False),
    (F, D("500"), True), (F, D("0"), False), (F, D("-5"), False),
    (FS, D("0"), True), (FS, D("10"), False),
])
def test_value_must_fit_the_type(type, value, ok):
    assert refused(code="X", type=type, value=value) is not ok


def test_dates_must_be_in_order():
    now = timezone.now()
    assert refused(code="X", type=P, value=D("10"), starts_at=now, ends_at=now - timedelta(days=1))
    assert not refused(code="Y", type=P, value=D("10"), starts_at=now, ends_at=now + timedelta(days=1))


@pytest.mark.parametrize("field", ["usage_limit", "usage_limit_per_email"])
def test_limits_must_be_positive(field):
    assert refused(code="X", type=P, value=D("10"), **{field: 0})


def test_min_order_must_be_positive():
    assert refused(code="X", type=P, value=D("10"), min_order_amount=D("0"))


# --- Usages ----------------------------------------------------------------------------

def make_order(number):
    method = ShippingMethod.objects.get_or_create(name="Dostava", defaults={"price": D("450.00")})[0]
    address = {"full_name": "Marko", "line1": "Ulica 1", "city": "Beograd", "postal_code": "11000", "country": "RS"}
    return Order.objects.create(
        order_number=number, email="kupac@example.com", phone="+381601234567",
        subtotal=D("2000.00"), discount_total=D("200.00"), shipping_total=D("450.00"),
        grand_total=D("2250.00"), tax_rate=D("20.00"), tax_total=D("375.00"),
        shipping_address=address, billing_address=address, shipping_method=method,
        shipping_method_name="Dostava", discount_code="ZIMA10",
    )


def test_one_code_per_order():
    code = DiscountCode.objects.create(code="ZIMA10", type=P, value=D("10"))
    other = DiscountCode.objects.create(code="LETO5", type=P, value=D("5"))
    order = make_order("SR-AAAAAA")
    DiscountUsage.objects.create(discount_code=code, order=order, email="kupac@example.com")
    with pytest.raises(IntegrityError), transaction.atomic():
        DiscountUsage.objects.create(discount_code=other, order=order, email="kupac@example.com")


def test_used_code_cannot_be_deleted():
    code = DiscountCode.objects.create(code="ZIMA10", type=P, value=D("10"))
    DiscountUsage.objects.create(discount_code=code, order=make_order("SR-AAAAAA"), email="kupac@example.com")
    with pytest.raises(ProtectedError):
        code.delete()


def test_unused_code_can_be_deleted():
    DiscountCode.objects.create(code="ZIMA10", type=P, value=D("10")).delete()
    assert not DiscountCode.objects.exists()