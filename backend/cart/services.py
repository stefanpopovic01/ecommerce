"""
Cart operations. Views call these; checkout will too.

The cart checks stock but never reserves it: holding stock for carts that are
abandoned would block real buyers. Stock is reserved at checkout.
"""
from django.conf import settings
from django.db import transaction

from catalog.models import Product, ProductVariant

from .models import Cart, CartItem, new_cart_token

CART_TOKEN_HEADER = "X-Cart-Token"  # noqa: S105 - a header name, not a secret


class CartError(Exception):
    """
    A cart change that can't be made. code is for the frontend (it translates by it);
    the same words as a cart line's `issue`, plus cart_not_active. Required, so no
    refusal can reach the customer as an English sentence only.
    """

    def __init__(self, message, code, available=None, max_quantity=None):
        super().__init__(message)
        self.code = code
        self.available = available
        self.max_quantity = max_quantity


def max_per_line():
    """Units of one variant a cart line (and so an order) may have. Against fake COD orders."""
    return settings.CART_MAX_QUANTITY_PER_LINE


def available_for(variant):
    inv = getattr(variant, "inventory", None)
    return inv.quantity - inv.reserved_quantity if inv else 0


def is_purchasable(variant):
    return variant.is_active and variant.product.status == Product.Status.ACTIVE


def _check_line_limit(quantity):
    limit = max_per_line()
    if quantity > limit:
        raise CartError(f"At most {limit} of each item per order.", "over_limit", max_quantity=limit)


def _check_stock(variant, quantity):
    available = available_for(variant)
    if quantity > available:
        if available == 0:
            raise CartError("This item is sold out.", "out_of_stock", available=0)
        raise CartError(f"Only {available} available.", "not_enough_stock", available=available)


def _lock_active(cart_id):
    """
    Lock the cart row and check it can still change. The status is read under the lock:
    a checkout of this cart that finished while we waited has marked it converted, and
    an item written now would be in no order and no active cart.
    """
    cart = Cart.objects.select_for_update().get(pk=cart_id)
    if cart.status != Cart.Status.ACTIVE:
        raise CartError("This cart has already been ordered or closed. Please reload it.", "cart_not_active")
    return cart


def _touch(cart):
    # Keeps updated_at current; the abandoned-cart cleanup will use it.
    cart.save(update_fields=["updated_at"])


def get_cart(request, create=False):
    """
    The caller's active cart: their own if logged in, otherwise the guest cart named
    by the X-Cart-Token header. With create=True, makes one if there isn't one.
    """
    user = request.user
    if user.is_authenticated:
        if create:
            # get_or_create retries the lookup if two requests try to create at once
            # (the one-active-cart constraint makes the second insert fail).
            cart, _ = Cart.objects.get_or_create(user=user, status=Cart.Status.ACTIVE)
            return cart
        return Cart.objects.filter(user=user, status=Cart.Status.ACTIVE).first()

    token = request.headers.get(CART_TOKEN_HEADER)
    if token:
        cart = Cart.objects.filter(token=token, user__isnull=True, status=Cart.Status.ACTIVE).first()
        if cart:
            return cart
    if create:
        return Cart.objects.create(token=new_cart_token())
    return None


@transaction.atomic
def add_item(cart, variant_id, quantity):
    """Add units of a variant; if it's already in the cart, the quantities add up."""
    # Lock the cart row so two "add" clicks at the same moment can't both create a row
    # for the same variant (the second waits, then sees the first one's row).
    _lock_active(cart.pk)

    variant = ProductVariant.objects.select_related("product", "inventory").filter(pk=variant_id).first()
    if variant is None or not is_purchasable(variant):
        raise CartError("This product is not available.", "unavailable")

    item = cart.items.filter(variant=variant).first()
    new_quantity = (item.quantity if item else 0) + quantity
    _check_line_limit(new_quantity)
    _check_stock(variant, new_quantity)

    if item:
        item.quantity = new_quantity
        item.save(update_fields=["quantity", "updated_at"])
    else:
        item = CartItem.objects.create(cart=cart, variant=variant, quantity=quantity, price_at_add=variant.price)
    _touch(cart)
    return item


@transaction.atomic
def set_quantity(item, quantity):
    _lock_active(item.cart_id)
    variant = ProductVariant.objects.select_related("product", "inventory").get(pk=item.variant_id)
    if not is_purchasable(variant):
        raise CartError("This product is no longer available. Remove it from the cart.", "unavailable")
    _check_line_limit(quantity)
    _check_stock(variant, quantity)
    item.quantity = quantity
    item.save(update_fields=["quantity", "updated_at"])
    _touch(item.cart)
    return item


@transaction.atomic
def remove_item(item):
    cart = item.cart
    item.delete()
    _touch(cart)


@transaction.atomic
def merge_guest_cart(guest_cart, user):
    """
    After login: move a guest cart's items into the user's cart.

    Quantities of the same variant add up, capped at what's in stock and at the
    per-line limit. Items that are
    no longer for sale are dropped. The guest cart is marked converted, so its token stops working.
    """
    guest_cart = Cart.objects.select_for_update().get(pk=guest_cart.pk)
    user_cart, _ = Cart.objects.get_or_create(user=user, status=Cart.Status.ACTIVE)
    if guest_cart.status != Cart.Status.ACTIVE or guest_cart.pk == user_cart.pk:
        return user_cart  # already merged (a repeated request): nothing to do
    Cart.objects.select_for_update().get(pk=user_cart.pk)

    existing = {item.variant_id: item for item in user_cart.items.all()}
    guest_items = guest_cart.items.select_related("variant__product", "variant__inventory")

    for guest_item in guest_items:
        variant = guest_item.variant
        if not is_purchasable(variant):
            continue
        allowed = min(available_for(variant), max_per_line())
        mine = existing.get(variant.pk)
        if mine:
            combined = mine.quantity + guest_item.quantity
            # Cap at stock and the line limit, but never take away units the user already had.
            mine.quantity = max(mine.quantity, min(combined, allowed))
            mine.save(update_fields=["quantity", "updated_at"])
        elif allowed > 0:
            CartItem.objects.create(cart=user_cart, variant=variant,
                                    quantity=min(guest_item.quantity, allowed),
                                    price_at_add=guest_item.price_at_add)

    guest_cart.status = Cart.Status.CONVERTED
    guest_cart.save(update_fields=["status", "updated_at"])
    _touch(user_cart)
    return user_cart