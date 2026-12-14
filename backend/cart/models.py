import secrets
import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from catalog.models import ProductVariant


def new_cart_token():
    return secrets.token_urlsafe(32)


class Cart(models.Model):
    """
    A shopping cart. Logged-in customers have one active cart tied to their account;
    guests have a cart identified by a random token the frontend sends in the X-Cart-Token header.
    """

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        CONVERTED = "converted", "Converted"   # merged into a user's cart, or turned into an order
        ABANDONED = "abandoned", "Abandoned"   # set by cleanup_carts after long inactivity; never reopened

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                             null=True, blank=True, related_name="carts")
    token = models.CharField(max_length=64, unique=True, null=True, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ACTIVE)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            # A logged-in customer has at most one active cart.
            models.UniqueConstraint(fields=["user"], condition=Q(status="active"),
                                    name="one_active_cart_per_user"),
            # Every cart belongs to someone: a user, or a guest holding the token.
            models.CheckConstraint(condition=Q(user__isnull=False) | Q(token__isnull=False),
                                   name="cart_has_user_or_token"),
        ]

    def __str__(self):
        owner = self.user.email if self.user_id else "guest"
        return f"Cart {owner} ({self.status})"


class CartItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    cart = models.ForeignKey(Cart, on_delete=models.CASCADE, related_name="items")
    variant = models.ForeignKey(ProductVariant, on_delete=models.PROTECT, related_name="cart_items")
    quantity = models.PositiveIntegerField()
    # The price when it was added; the customer always pays the current price.
    # Kept so the cart can say "the price has changed since you added this".
    price_at_add = models.DecimalField(max_digits=10, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["cart", "variant"], name="one_row_per_variant_in_cart"),
            models.CheckConstraint(condition=Q(quantity__gt=0), name="cart_item_quantity_positive"),
        ]

    def __str__(self):
        return f"{self.quantity} × {self.variant_id}"