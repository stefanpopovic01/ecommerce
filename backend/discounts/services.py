"""
Is this discount code usable right now, for this cart and this customer?

The amount itself is calculated in orders.services.calculate_totals (it's part of the
order's totals). This module only answers yes or no, with a reason the frontend can show.
"""
from django.utils import timezone

from .models import DiscountCode, DiscountUsage


class DiscountError(Exception):
    """The code can't be used. code is for the frontend, message for the customer, details for either."""

    def __init__(self, message, code, **details):
        super().__init__(message)
        self.code = code
        self.details = details


def normalize_code(text):
    return (text or "").strip().upper()


def find_code(text, lock=False):
    """
    The code the customer typed, any case. lock=True inside checkout: the row stays
    locked until the transaction ends, so two checkouts can't both take the last use.
    """
    queryset = DiscountCode.objects.select_for_update() if lock else DiscountCode.objects
    code = queryset.filter(code=normalize_code(text)).first()
    if code is None:
        raise DiscountError("This discount code doesn't exist.", "discount_not_found")
    return code


def times_used(code, email=None):
    """Uses that count toward the limits: every order with this code except cancelled ones."""
    usages = DiscountUsage.objects.filter(discount_code=code).exclude(order__status="cancelled")
    if email is not None:
        usages = usages.filter(email=email.strip().lower())
    return usages.count()


def check_code(code, *, subtotal, email):
    """
    Raise DiscountError if the code can't be used on a cart with this subtotal by this email.
    Cheap checks first; the two counting queries only run if everything else passes.
    """
    now = timezone.now()
    if not code.is_active:
        raise DiscountError("This discount code is no longer active.", "discount_inactive")
    if code.starts_at and now < code.starts_at:
        raise DiscountError("This discount code isn't valid yet.", "discount_not_started")
    if code.ends_at and now >= code.ends_at:
        raise DiscountError("This discount code has expired.", "discount_expired")
    if code.min_order_amount and subtotal < code.min_order_amount:
        raise DiscountError(f"This code needs an order of at least {code.min_order_amount} RSD.",
                            "discount_min_order", min_order_amount=code.min_order_amount)
    if code.usage_limit is not None and times_used(code) >= code.usage_limit:
        raise DiscountError("This discount code has been used up.", "discount_used_up")
    if code.usage_limit_per_email is not None and email and times_used(code, email) >= code.usage_limit_per_email:
        raise DiscountError("You have already used this discount code.", "discount_already_used")