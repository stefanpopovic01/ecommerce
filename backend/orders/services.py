import secrets
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.db import IntegrityError, transaction

from .models import Order

# 31 characters: no 0/O, 1/I/L, so the number can be read over the phone without "was that a zero?"
ORDER_NUMBER_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
ORDER_NUMBER_LENGTH = 6          # 31^6 ≈ 887 million combinations
ORDER_NUMBER_ATTEMPTS = 5
ORDER_NUMBER_CONSTRAINT = "orders_order_order_number_key"   # Postgres' name for unique=True on order_number


def generate_order_number():
    """
    "SR-7K4M9Q". Random, so it says nothing about how many orders the shop has.
    secrets, not random: random's numbers can be predicted from earlier ones, and
    order number + email is how a guest will look up their order.
    """
    prefix = getattr(settings, "ORDER_NUMBER_PREFIX", "SR")
    code = "".join(secrets.choice(ORDER_NUMBER_ALPHABET) for _ in range(ORDER_NUMBER_LENGTH))
    return f"{prefix}-{code}"


def _is_order_number_collision(error):
    cause = error.__cause__                      # the psycopg error Django wrapped
    return getattr(getattr(cause, "diag", None), "constraint_name", None) == ORDER_NUMBER_CONSTRAINT


def create_order_with_number(**fields):
    """
    Create an Order with a fresh random number, trying again if the number is taken.

    We don't check "does this number exist?" first: between that check and the insert,
    another checkout could take the same number. Instead we just insert and let the
    unique constraint decide. Each attempt runs in its own savepoint (the inner atomic),
    so a collision rolls back only that attempt, not the checkout transaction around it.
    """
    for _ in range(ORDER_NUMBER_ATTEMPTS):
        try:
            with transaction.atomic():
                return Order.objects.create(order_number=generate_order_number(), **fields)
        except IntegrityError as error:
            if not _is_order_number_collision(error):
                raise                            # a real problem (e.g. totals don't add up): don't hide it
    raise RuntimeError(f"Could not find a free order number in {ORDER_NUMBER_ATTEMPTS} attempts.")


# --- Totals ---------------------------------------------------------------------

CENT = Decimal("0.01")


def money(value):
    """
    Round to 2 decimals, halves up (2.345 -> 2.35), like receipts in Serbia.
    Python's default is "banker's rounding" (2.345 -> 2.34, to the even digit), which
    customers and accountants would see as a mistake.
    """
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class Totals:
    subtotal: Decimal
    discount_total: Decimal
    shipping_total: Decimal
    grand_total: Decimal
    tax_rate: Decimal
    tax_total: Decimal


def calculate_totals(lines, shipping_method, discount_total=Decimal("0")):
    """
    lines: (unit_price, quantity) pairs, e.g. [(Decimal("1990.00"), 2)].
    No database, no request: same input, same output. Checkout uses it to fill the order,
    and the numbers satisfy the CHECK constraints from step 1 by construction.

    Prices include PDV, so PDV is never added: tax_total is the part of grand_total that
    is PDV (grand_total x rate / (100 + rate)), shown on the order and receipt only.
    """
    if not lines:
        raise ValueError("An order needs at least one line.")
    for unit_price, quantity in lines:
        if not isinstance(unit_price, Decimal):
            raise TypeError(f"Prices must be Decimal, got {type(unit_price).__name__}.")  # floats lose paras
        if unit_price < 0 or not isinstance(quantity, int) or quantity <= 0:
            raise ValueError(f"Bad line: {unit_price} x {quantity}.")

    subtotal = money(sum((unit_price * quantity for unit_price, quantity in lines), Decimal("0")))
    discount_total = min(money(discount_total), subtotal)          # a discount never makes it negative
    # Free-shipping threshold is checked after the discount: a code can't push a 4800 cart to "free".
    shipping_total = money(shipping_method.price_for(subtotal - discount_total))
    grand_total = subtotal - discount_total + shipping_total

    tax_rate = Decimal(str(getattr(settings, "PDV_RATE", "20.00")))
    tax_total = money(grand_total * tax_rate / (100 + tax_rate))

    return Totals(subtotal, discount_total, shipping_total, grand_total, tax_rate, tax_total)