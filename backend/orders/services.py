import secrets
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.core import signing
from django.db import IntegrityError, transaction
from django.db.models import Prefetch

from cart.models import Cart
from cart.services import is_purchasable
from catalog.inventory import InsufficientStock, commit_sale, reserve_stock
from catalog.models import ProductImage
from shipping.models import ShippingMethod

from .models import Order, OrderEvent, OrderItem, Payment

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


# --- Checkout ---------------------------------------------------------------------

class CheckoutError(Exception):
    """Checkout refused. code is for the frontend, message for the customer, details for either."""

    def __init__(self, message, code, **details):
        super().__init__(message)
        self.code = code
        self.details = details


def _owns(cart, user, cart_token):
    if user is not None and user.is_authenticated:
        return cart.user_id == user.id
    return cart.user_id is None and bool(cart_token) and secrets.compare_digest(cart.token or "", cart_token)


def place_order(*, cart_id, user, cart_token, email, phone, shipping_method_id,
                shipping_address, billing_address, expected_total, customer_note=""):
    """
    Turn a cart into an order, all or nothing. Returns (order, created).

    created=False means this cart was already ordered (double click, retried request):
    we return that order instead of making a second one.

    Locks, always in this order: the cart row first, then inventory rows sorted by
    variant (inside reserve_stock). Everything that decides anything is read after
    the cart lock, never trusted from what the customer saw earlier.
    """
    with transaction.atomic():
        # 1. Lock the cart. A second checkout of the same cart waits here until we commit.
        cart = Cart.objects.select_for_update().filter(pk=cart_id).first()
        if cart is None or not _owns(cart, user, cart_token):
            raise CheckoutError("Cart not found.", "cart_not_found")    # same answer for "not yours"

        if cart.status == Cart.Status.CONVERTED:
            order = Order.objects.filter(cart=cart).first()
            if order is not None:
                return order, False                                   # the retry gets the first order back
        if cart.status != Cart.Status.ACTIVE:
            raise CheckoutError("This cart can no longer be ordered.", "cart_not_active")

        # 2. Fresh read of everything the order depends on.
        items = list(cart.items.select_related("variant__product").prefetch_related(Prefetch(
            "variant__product__images",
            queryset=ProductImage.objects.order_by("sort_order", "created_at")[:1],
            to_attr="primary_images",
        )))
        if not items:
            raise CheckoutError("Your cart is empty.", "cart_empty")
        unavailable = [i.variant.sku for i in items if not is_purchasable(i.variant)]
        if unavailable:
            raise CheckoutError("Some items are no longer available.", "unavailable", skus=unavailable)

        method = ShippingMethod.objects.active().filter(pk=shipping_method_id).first()
        if method is None:
            raise CheckoutError("This shipping method is not available.", "shipping_method_unavailable")
        if not method.requires_address:
            shipping_address = {}                                     # pickup: nothing to ship to
        elif not shipping_address:
            raise CheckoutError("A delivery address is required.", "address_required")
        if not billing_address:
            raise CheckoutError("A billing address is required.", "address_required")

        # 3. Totals from today's prices, compared with what the customer was shown.
        totals = calculate_totals([(i.variant.price, i.quantity) for i in items], method)
        if totals.grand_total != expected_total:
            raise CheckoutError("Prices changed since you opened checkout. Please review your order.",
                                "price_changed", subtotal=totals.subtotal,
                                shipping_total=totals.shipping_total, grand_total=totals.grand_total)

        # 4. The order itself (number retried in its own savepoint, see step 2).
        order = create_order_with_number(
            cart=cart,
            user=user if user is not None and user.is_authenticated else None,
            email=email, phone=phone,
            subtotal=totals.subtotal, discount_total=totals.discount_total,
            shipping_total=totals.shipping_total, grand_total=totals.grand_total,
            tax_rate=totals.tax_rate, tax_total=totals.tax_total,
            shipping_address=shipping_address, billing_address=billing_address,
            shipping_method=method, shipping_method_name=method.name,
            customer_note=customer_note,
        )

        # 5. Stock. COD: it leaves the shelf now, as two logged steps (reserved, then sold).
        #    reserve_stock locks the inventory rows sorted by variant and re-checks under the lock;
        #    if it raises, everything above rolls back with it: no order, no stock change.
        quantities = {i.variant_id: i.quantity for i in items}
        note = f"Order {order.order_number}"
        try:
            reserve_stock(quantities, note=note, order=order)
        except InsufficientStock:
            raise CheckoutError("Some items are no longer in stock in that quantity. Please check your cart.",
                                "out_of_stock") from None
        commit_sale(quantities, note=note, order=order)

        # 6. Snapshots, payment, timeline.
        OrderItem.objects.bulk_create([
            OrderItem(
                order=order, variant=i.variant,
                product_name=i.variant.product.name, sku=i.variant.sku,
                variant_attributes=i.variant.attributes,
                image=_primary_image(i.variant),
                unit_price=i.variant.price, quantity=i.quantity,
                line_total=i.variant.price * i.quantity,
            )
            for i in items
        ])
        Payment.objects.create(order=order, provider=Order.PaymentMethod.COD, amount=order.grand_total)
        OrderEvent.objects.create(order=order, type=OrderEvent.Type.STATUS_CHANGED,
                                  to_value=Order.Status.PENDING, note="Order placed.")

        # 7. The cart is done. A retry now finds it converted and gets this order (step 1).
        cart.status = Cart.Status.CONVERTED
        cart.save(update_fields=["status", "updated_at"])

    return order, True


def _primary_image(variant):
    images = getattr(variant.product, "primary_images", [])
    return images[0].image.public_id if images and images[0].image else ""


# --- Guest access -------------------------------------------------------------------

GUEST_TOKEN_SALT = "orders.guest-access"


def make_guest_token(order):
    """
    The token in a guest's "view your order" link: the order id, signed with SECRET_KEY.
    Anyone can read the id inside, nobody can make one for another order without the key.
    The salt keeps these tokens useless anywhere else Django signs things (password reset...).
    No expiry: the link in the confirmation email keeps working.
    """
    return signing.dumps(str(order.pk), salt=GUEST_TOKEN_SALT)


def order_from_guest_token(token):
    """The guest order the token points to, or None if it's forged, broken or not a guest order."""
    try:
        order_id = signing.loads(token, salt=GUEST_TOKEN_SALT)
    except signing.BadSignature:
        return None
    return Order.objects.filter(pk=order_id, user__isnull=True).prefetch_related("items").first()