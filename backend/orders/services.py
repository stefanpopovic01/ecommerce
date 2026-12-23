import secrets
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.core import signing
from django.db import IntegrityError, transaction
from django.db.models import Prefetch, Q
from django.utils import timezone

from cart.models import Cart
from cart.services import is_purchasable, max_per_line
from catalog.inventory import InsufficientStock, commit_sale, reserve_stock, return_stock
from catalog.models import ProductImage
from discounts.models import DiscountUsage
from discounts.services import DiscountError, check_code, email_key, find_code
from shipping.couriers import CourierError, get_provider
from shipping.models import ShippingMethod

from . import emails
from .models import Order, OrderEvent, OrderItem, Payment, Shipment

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


def calculate_totals(lines, shipping_method, discount=None):
    """
    lines: (unit_price, quantity) pairs, e.g. [(Decimal("1990.00"), 2)].
    discount: a DiscountCode (already checked as usable) or None.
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

    # Discounts apply to the items only. Free shipping zeroes the shipping instead.
    discount_total, free_shipping = Decimal("0.00"), False
    if discount is not None:
        if discount.type == "percentage":
            discount_total = money(subtotal * discount.value / 100)
        elif discount.type == "fixed_amount":
            discount_total = min(money(discount.value), subtotal)   # never below zero
        elif discount.type == "free_shipping":
            free_shipping = True

    # Free-shipping threshold is checked after the discount: a code can't push a 4800 cart to "free".
    shipping_total = Decimal("0.00") if free_shipping else money(shipping_method.price_for(subtotal - discount_total))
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


def _owned_cart(cart_id, user, cart_token, lock):
    """The caller's cart (locked if asked). Someone else's cart looks exactly like a missing one."""
    queryset = Cart.objects.select_for_update() if lock else Cart.objects
    cart = queryset.filter(pk=cart_id).first()
    if cart is None or not _owns(cart, user, cart_token):
        raise CheckoutError("Cart not found.", "cart_not_found")
    return cart


def _purchasable_items(cart):
    """The cart's items, freshly read. Refuses an empty cart or anything no longer for sale."""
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
    # The cart enforces the limit too; this catches lines added before it existed or was lowered.
    limit = max_per_line()
    over = [i.variant.sku for i in items if i.quantity > limit]
    if over:
        raise CheckoutError(f"At most {limit} of each item per order.", "over_limit",
                            skus=over, max_quantity=limit)
    return items


def _check_open_orders(email, phone, user):
    """
    Refuse a new order while this customer already has CHECKOUT_MAX_OPEN_ORDERS orders
    nobody has confirmed yet. "This customer" = same email, same phone or same account,
    so changing just one of them doesn't help. Against fake cash-on-delivery orders:
    each one takes stock off the shelf until staff cancel it.

    Not locked: two checkouts at the very same moment from different carts can both
    pass and end one over the limit. That's acceptable; the limit is there to stop
    a script placing hundreds, not to be exact.
    """
    limit = settings.CHECKOUT_MAX_OPEN_ORDERS
    same_customer = Q(email__iexact=email) | Q(phone=phone)
    if user is not None and user.is_authenticated:
        same_customer |= Q(user=user)
    if Order.objects.filter(same_customer, status=Order.Status.PENDING).count() >= limit:
        raise CheckoutError(
            f"You already have {limit} orders waiting for confirmation. We'll contact you about them soon.",
            "too_many_open_orders", limit=limit,
        )


def _active_method(shipping_method_id):
    method = ShippingMethod.objects.active().filter(pk=shipping_method_id).first()
    if method is None:
        raise CheckoutError("This shipping method is not available.", "shipping_method_unavailable")
    return method


def _totals_with_code(items, method, discount_code, email, lock, phone=""):
    """
    Totals for these items, with the discount code if one was given. lock=True in checkout:
    the code row stays locked until the order is saved, so its last use can't be taken twice.
    Returns (totals, discount or None).
    """
    lines = [(i.variant.price, i.quantity) for i in items]
    if not discount_code:
        return calculate_totals(lines, method), None
    try:
        discount = find_code(discount_code, lock=lock)
        check_code(discount, subtotal=calculate_totals(lines, method).subtotal, email=email, phone=phone)
    except DiscountError as error:
        raise CheckoutError(str(error), error.code, **error.details) from None
    return calculate_totals(lines, method, discount=discount), discount


def preview_totals(*, cart_id, user, cart_token, shipping_method_id, discount_code="", email=""):
    """
    What checkout would charge right now: same checks and same math as place_order,
    but nothing is locked or saved. The checkout page shows these numbers and sends
    grand_total back as expected_total.
    Without an email (guest hasn't typed it yet) the per-email limit is checked at checkout.
    """
    cart = _owned_cart(cart_id, user, cart_token, lock=False)
    if cart.status != Cart.Status.ACTIVE:
        raise CheckoutError("This cart can no longer be ordered.", "cart_not_active")
    items = _purchasable_items(cart)
    method = _active_method(shipping_method_id)
    return _totals_with_code(items, method, discount_code, email, lock=False)


def place_order(*, cart_id, user, cart_token, email, phone, shipping_method_id,
                shipping_address, billing_address, expected_total, customer_note="", discount_code=""):
    """
    Turn a cart into an order, all or nothing. Returns (order, created).

    created=False means this cart was already ordered (double click, retried request):
    we return that order instead of making a second one.

    Locks, always in this order: the cart row, then the discount code row, then inventory
    rows sorted by variant (inside reserve_stock). Everything that decides anything is
    read after the cart lock, never trusted from what the customer saw earlier.
    """
    with transaction.atomic():
        # 1. Lock the cart. A second checkout of the same cart waits here until we commit.
        cart = _owned_cart(cart_id, user, cart_token, lock=True)
        if cart.status == Cart.Status.CONVERTED:
            order = Order.objects.filter(cart=cart).first()
            if order is not None:
                return order, False                                   # the retry gets the first order back
        if cart.status != Cart.Status.ACTIVE:
            raise CheckoutError("This cart can no longer be ordered.", "cart_not_active")

        # 2. Fresh read of everything the order depends on.
        _check_open_orders(email, phone, user)
        items = _purchasable_items(cart)
        method = _active_method(shipping_method_id)
        if not method.requires_address:
            shipping_address = {}                                     # pickup: nothing to ship to
        elif not shipping_address:
            raise CheckoutError("A delivery address is required.", "address_required")
        if not billing_address:
            raise CheckoutError("A billing address is required.", "address_required")

        # 3. Totals from today's prices (and the code, locked), compared with what the customer was shown.
        totals, discount = _totals_with_code(items, method, discount_code, email, lock=True, phone=phone)
        if totals.grand_total != expected_total:
            raise CheckoutError("Prices changed since you opened checkout. Please review your order.",
                                "price_changed", subtotal=totals.subtotal, discount_total=totals.discount_total,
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
            discount_code=discount.code if discount else "",
            customer_note=customer_note,
        )

        # 5. Stock. COD: it leaves the shelf now, as two logged steps (reserved, then sold).
        #    reserve_stock locks the inventory rows sorted by variant and re-checks under the lock;
        #    if it raises, everything above rolls back with it: no order, no stock change.
        quantities = {i.variant_id: i.quantity for i in items}
        note = f"Porudžbina {order.order_number}"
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
        if discount is not None:
            DiscountUsage.objects.create(discount_code=discount, order=order, email=email.strip().lower(),
                                         email_key=email_key(email))
        OrderEvent.objects.create(order=order, type=OrderEvent.Type.STATUS_CHANGED,
                                  to_value=Order.Status.PENDING, note="Porudžbina je primljena.")

        # 7. The cart is done. A retry now finds it converted and gets this order (step 1).
        cart.status = Cart.Status.CONVERTED
        cart.save(update_fields=["status", "updated_at"])

        # Only after the commit: a rolled-back checkout sends nothing. robust=True: if the
        # mail server fails, it's logged and the customer still gets their order (a retried
        # request returns early above, so the email is never sent twice).
        transaction.on_commit(lambda: emails.send_order_confirmation(order), robust=True)

    return order, True


def _primary_image(variant):
    images = getattr(variant.product, "primary_images", [])
    return images[0].image.public_id if images and images[0].image else ""


# --- Guest access -------------------------------------------------------------------

GUEST_TOKEN_SALT = "orders.guest-access"  # noqa: S105 - a signing label; the secret is SECRET_KEY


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


# --- Staff actions -----------------------------------------------------------------
#
# Every action: lock the order row, check the move is allowed *under the lock*, do it,
# write an event. Two staff clicking at once: the second waits, then sees the new
# status and is refused if its move no longer makes sense.
# Lock order: order row first, then inventory sorted by variant (inside return_stock).

S = Order.Status

ALLOWED = {
    S.PENDING: {S.CONFIRMED, S.CANCELLED},
    S.CONFIRMED: {S.PACKED, S.CANCELLED},
    S.PACKED: {S.SHIPPED, S.CANCELLED},           # pickup orders: PACKED → DELIVERED instead
    S.SHIPPED: {S.DELIVERED, S.RETURNED},         # returned = came back undelivered
    S.DELIVERED: {S.RETURNED},                    # returned = 14-day withdrawal
    S.CANCELLED: set(),
    S.RETURNED: set(),
}
EDITABLE = {S.PENDING, S.CONFIRMED}
NEEDS_RECEIPT = {S.PACKED, S.SHIPPED, S.DELIVERED}       # the goods left (or are leaving) the shop


class OrderActionError(Exception):
    """A staff action that can't be done, with a message for the dashboard."""

    def __init__(self, message, code):
        super().__init__(message)
        self.code = code


def _is_pickup(order):
    return not order.shipping_method.requires_address


def _lock(order):
    return Order.objects.select_for_update().select_related("shipping_method").get(pk=order.pk)


def _event(order, type, by, from_value="", to_value="", note=""):
    OrderEvent.objects.create(order=order, type=type, from_value=from_value, to_value=to_value,
                              note=note, created_by=by)


def allowed_moves(order):
    """The statuses this order can move to now. The one place that knows the rules."""
    if order.status == S.PACKED and _is_pickup(order):
        return {S.DELIVERED, S.CANCELLED}         # handed over in the shop, never shipped
    return set(ALLOWED[order.status])


ACTION_FOR_STATUS = {S.CONFIRMED: "confirm", S.PACKED: "pack", S.SHIPPED: "ship",
                     S.DELIVERED: "deliver", S.CANCELLED: "cancel", S.RETURNED: "return"}


def available_actions(order):
    """
    Which staff actions make sense for this order right now, so the dashboard shows
    only buttons that will work. Same rules as the actions themselves, nothing duplicated.
    """
    actions = [ACTION_FOR_STATUS[status] for status in allowed_moves(order)]
    if _can_be_marked_paid(order):
        actions.append("mark_paid")
    if order.status == S.RETURNED and order.payment_status == Order.PaymentStatus.PAID:
        actions.append("mark_refunded")
    if order.status in EDITABLE:
        actions.append("edit")
    if order.status in NEEDS_RECEIPT | {S.RETURNED}:
        actions.append("fiscal_receipt")
    actions.append("note")
    order_of_buttons = ["confirm", "pack", "ship", "deliver", "return", "cancel",
                        "mark_paid", "mark_refunded", "fiscal_receipt", "edit", "note"]
    return sorted(actions, key=order_of_buttons.index)


def _can_be_marked_paid(order):
    """
    Unpaid, and the courier has (or had) the customer's cash: shipped, delivered, or
    returned after delivery while the courier's payout was still on its way. A return
    from "shipped" fails the payment (no cash was collected), so a returned order with
    a payment still pending is one that was delivered and paid for.
    """
    if order.payment_status != Order.PaymentStatus.UNPAID:
        return False
    if order.status in {S.SHIPPED, S.DELIVERED}:
        return True
    return order.status == S.RETURNED and order.payments.filter(status=Payment.Status.PENDING).exists()


def _move(order, to, by, note=""):
    """Change the status of an already locked order, or refuse."""
    if to not in allowed_moves(order):
        raise OrderActionError(f"An order that is {order.status} can't become {to}.", "invalid_transition")
    old = order.status
    order.status = to
    order.save(update_fields=["status", "updated_at"])
    _event(order, OrderEvent.Type.STATUS_CHANGED, by, old, to, note)


def _quantities(order):
    return {item.variant_id: item.quantity for item in order.items.all()}


def _active_shipment(order):
    return order.shipments.exclude(status__in=[Shipment.Status.CANCELLED, Shipment.Status.RETURNED]) \
        .order_by("-created_at").first()


@transaction.atomic
def confirm_order(order, *, by, note=""):
    order = _lock(order)
    _move(order, S.CONFIRMED, by, note)
    return order


@transaction.atomic
def pack_order(order, *, by, note="", fiscal_receipt_number=""):
    """Packed. Staff usually issue the fiscal receipt now (it goes into the box) and can type its number."""
    order = _lock(order)
    _move(order, S.PACKED, by, note)
    if fiscal_receipt_number.strip():
        _set_receipt(order, fiscal_receipt_number, by)
    return order


def _set_receipt(order, number, by):
    old, order.fiscal_receipt_number = order.fiscal_receipt_number, number.strip()
    order.save(update_fields=["fiscal_receipt_number", "updated_at"])
    text = f"Fiskalni račun: {order.fiscal_receipt_number}"
    _event(order, OrderEvent.Type.NOTE, by, note=f"{text} (ranije {old})" if old else text)


@transaction.atomic
def set_fiscal_receipt(order, *, by, fiscal_receipt_number):
    """Record (or correct) the receipt number after packing, e.g. when it was forgotten."""
    if not fiscal_receipt_number.strip():
        raise OrderActionError("Enter the fiscal receipt number.", "receipt_required")
    order = _lock(order)
    if order.status not in NEEDS_RECEIPT | {S.RETURNED}:
        raise OrderActionError("A receipt number can be added once the order is packed.", "not_packed")
    if fiscal_receipt_number.strip() != order.fiscal_receipt_number:
        _set_receipt(order, fiscal_receipt_number, by)
    return order


@transaction.atomic
def ship_order(order, *, by, tracking_number="", note=""):
    """
    Hand the package to the courier. The courier comes from the shipping method; with
    "manual" staff type the tracking number from the courier's website.
    (A real courier API would be called here, inside the lock. When the first adapter
    is written, revisit: slow HTTP while holding the lock is what we avoid in checkout.)
    """
    order = _lock(order)
    if _is_pickup(order):
        raise OrderActionError("Pickup orders are handed over in the shop, not shipped.", "pickup_order")
    _move(order, S.SHIPPED, by, note)

    shipment = Shipment(
        order=order, courier=order.shipping_method.courier,
        cod_amount=order.grand_total if order.payment_status == Order.PaymentStatus.UNPAID else 0,
    )
    try:
        result = get_provider(shipment.courier).create_shipment(shipment, tracking_number=tracking_number)
    except CourierError as error:
        raise OrderActionError(str(error), "courier_error") from None   # rolls back the status too

    shipment.tracking_number = result.tracking_number
    shipment.label_url = result.label_url
    shipment.raw_response = result.raw or {}
    shipment.status = Shipment.Status.IN_TRANSIT
    shipment.shipped_at = timezone.now()
    try:
        with transaction.atomic():                # savepoint: a duplicate number mustn't break the outer transaction
            shipment.save()
    except IntegrityError:
        raise OrderActionError("This tracking number is already used by another shipment.",
                               "duplicate_tracking") from None
    _event(order, OrderEvent.Type.SHIPMENT_CREATED, by, note=f"{shipment.courier}: {shipment.tracking_number}")
    transaction.on_commit(lambda: emails.send_order_shipped(order, shipment), robust=True)
    return order


@transaction.atomic
def deliver_order(order, *, by, delivered_at=None, note=""):
    """
    Delivered (or, for pickup, collected in the shop). Staff call this today; a courier
    sync will call it later with the courier's own delivery time and by=None.
    """
    order = _lock(order)
    _move(order, S.DELIVERED, by, note)
    shipment = _active_shipment(order)
    if shipment is not None:
        shipment.status = Shipment.Status.DELIVERED
        shipment.delivered_at = delivered_at or timezone.now()
        shipment.save(update_fields=["status", "delivered_at", "updated_at"])
    return order


@transaction.atomic
def cancel_order(order, *, by, reason):
    """Cancel before it ships: stock back on the shelf, the pending COD payment fails."""
    if not reason.strip():
        raise OrderActionError("Give a reason for cancelling.", "reason_required")
    order = _lock(order)
    _move(order, S.CANCELLED, by, reason)
    return_stock(_quantities(order), user=by, note=f"Porudžbina {order.order_number} je otkazana", order=order)
    order.payments.filter(status=Payment.Status.PENDING).update(status=Payment.Status.FAILED,
                                                                updated_at=timezone.now())
    transaction.on_commit(lambda: emails.send_order_cancelled(order), robust=True)
    return order


@transaction.atomic
def return_order(order, *, by, restock=True, note=""):
    """
    The goods came back: undelivered (from shipped) or withdrawn (from delivered).
    restock=False when they're damaged; staff can correct stock later.
    """
    order = _lock(order)
    was_shipped = order.status == S.SHIPPED
    _move(order, S.RETURNED, by, note)
    if was_shipped:
        shipment = _active_shipment(order)
        if shipment is not None:
            shipment.status = Shipment.Status.RETURNED
            shipment.save(update_fields=["status", "updated_at"])
        # Never delivered: the courier collected no cash, so the COD payment failed (as when cancelled).
        order.payments.filter(status=Payment.Status.PENDING).update(status=Payment.Status.FAILED,
                                                                    updated_at=timezone.now())
    if restock:
        return_stock(_quantities(order), user=by, note=f"Porudžbina {order.order_number} je vraćena", order=order)
    return order


@transaction.atomic
def mark_paid(order, *, by, note=""):
    """
    COD money arrived (courier payout, or cash in the shop for pickup). Also after a
    withdrawal: the order is returned, but the cash the courier collected still arrives.
    """
    order = _lock(order)
    if order.payment_status != Order.PaymentStatus.UNPAID:
        raise OrderActionError(f"This order is already {order.payment_status}.", "invalid_payment_change")
    if not _can_be_marked_paid(order):
        raise OrderActionError("Only orders the courier collected cash for can be marked paid.", "not_shipped")
    order.payment_status = Order.PaymentStatus.PAID
    order.save(update_fields=["payment_status", "updated_at"])
    order.payments.filter(status=Payment.Status.PENDING).update(status=Payment.Status.SUCCEEDED,
                                                                updated_at=timezone.now())
    _event(order, OrderEvent.Type.PAYMENT_CHANGED, by, "unpaid", "paid", note)
    return order


@transaction.atomic
def mark_refunded(order, *, by, note=""):
    """We sent the money back (by bank transfer, outside the system).

    Only returned orders: a cancelled order is never paid, because cash on delivery is
    paid only after shipping and cancelling works only before it. Card payments, once
    added, will refund a cancelled order through the payment provider instead.
    """
    order = _lock(order)
    if order.status != S.RETURNED:
        raise OrderActionError("Only returned orders can be refunded.", "not_returned")
    if order.payment_status != Order.PaymentStatus.PAID:
        raise OrderActionError("Only paid orders can be refunded.", "invalid_payment_change")
    order.payment_status = Order.PaymentStatus.REFUNDED
    order.save(update_fields=["payment_status", "updated_at"])
    order.payments.filter(status=Payment.Status.SUCCEEDED).update(status=Payment.Status.REFUNDED,
                                                                  updated_at=timezone.now())
    _event(order, OrderEvent.Type.PAYMENT_CHANGED, by, "paid", "refunded", note)
    return order


@transaction.atomic
def add_note(order, *, by, note):
    if not note.strip():
        raise OrderActionError("The note is empty.", "empty_note")
    _event(order, OrderEvent.Type.NOTE, by, note=note)


# How update_order_details names a changed field in the history.
DETAIL_NAMES = {"phone": "telefon", "shipping_address": "adresa za dostavu",
                "billing_address": "adresa za račun", "customer_note": "napomena kupca"}


@transaction.atomic
def update_order_details(order, *, by, **changes):
    """
    The customer called: different phone, address or note. Only before packing.
    changes: any of phone, shipping_address, billing_address, customer_note.
    """
    order = _lock(order)
    if order.status not in EDITABLE:
        raise OrderActionError("Orders can only be changed before they are packed.", "not_editable")
    if "shipping_address" in changes and _is_pickup(order):
        raise OrderActionError("Pickup orders have no delivery address.", "pickup_order")
    changed = [field for field, value in changes.items() if getattr(order, field) != value]
    if not changed:
        return order
    for field in changed:
        setattr(order, field, changes[field])
    order.save(update_fields=[*changed, "updated_at"])
    _event(order, OrderEvent.Type.NOTE, by, note="Izmenjeno: " + ", ".join(DETAIL_NAMES[field] for field in changed))
    return order