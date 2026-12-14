"""
Is this discount code usable right now, for this cart and this customer?

The amount itself is calculated in orders.services.calculate_totals (it's part of the
order's totals). This module only answers yes or no, with a reason the frontend can show.
"""
from django.db.models import Q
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


GMAIL_DOMAINS = ("gmail.com", "googlemail.com")


def email_key(email):
    """
    One spelling per mailbox, so "once per customer" can't be dodged by writing the
    same address differently. Both of these reach marko@gmail.com's inbox:
        M.arko+popust@gmail.com  ->  marko@gmail.com
        marko+2@googlemail.com   ->  marko@gmail.com
    "+anything" is dropped for every provider (Gmail, Outlook, iCloud... deliver it to
    the same inbox); dots only for Gmail, the one big provider that ignores them.
    Only for counting: orders and emails keep the address exactly as typed.
    The 0002 migration has a frozen copy of this; change both together, deliberately.
    """
    local, _, domain = email.strip().lower().rpartition("@")
    local = local.split("+", 1)[0]
    if domain in GMAIL_DOMAINS:
        local = local.replace(".", "")
        domain = "gmail.com"
    return f"{local}@{domain}"


def _counted_usages(code):
    """Uses that count toward the limits: every order with this code except cancelled ones."""
    return DiscountUsage.objects.filter(discount_code=code).exclude(order__status="cancelled")


def times_used(code):
    return _counted_usages(code).count()


def times_used_by_customer(code, *, email="", phone=""):
    """
    Uses by this customer: the same mailbox (see email_key) or the same phone number,
    so a new email alone doesn't make a new customer. Phones are compared as stored
    on orders (E.164, "+381601234567"), which checkout always produces.
    """
    same_customer = Q()
    if email:
        same_customer |= Q(email_key=email_key(email))
    if phone:
        same_customer |= Q(order__phone=phone)
    if not same_customer:
        return 0
    return _counted_usages(code).filter(same_customer).count()


def check_code(code, *, subtotal, email, phone=""):
    """
    Raise DiscountError if the code can't be used on a cart with this subtotal by this customer.
    Cheap checks first; the two counting queries only run if everything else passes.
    Without a phone (checkout preview) only the email is checked; checkout checks both.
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
    if (code.usage_limit_per_email is not None and (email or phone)
            and times_used_by_customer(code, email=email, phone=phone) >= code.usage_limit_per_email):
        raise DiscountError("You have already used this discount code.", "discount_already_used")