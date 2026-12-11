import uuid
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q

from .couriers import PROVIDERS


def validate_courier(value):
    if value not in PROVIDERS:
        raise ValidationError(f"Unknown courier '{value}'. Available: {', '.join(PROVIDERS)}.")


class ShippingMethodQuerySet(models.QuerySet):
    def active(self):
        return self.filter(is_active=True)


class ShippingMethod(models.Model):
    """What the customer picks at checkout: 'Dostava na adresu', 'Lično preuzimanje'..."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=255, blank=True)   # what days can't say: "Samo za Beograd"
    estimated_days_min = models.PositiveSmallIntegerField(null=True, blank=True)  # working days; empty = don't show
    estimated_days_max = models.PositiveSmallIntegerField(null=True, blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    free_over = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
        help_text="Free when the cart subtotal is at least this much. Empty = never free.",
    )
    requires_address = models.BooleanField(default=True)          # False for in-store pickup
    courier = models.CharField(max_length=30, default="manual", validators=[validate_courier])
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = ShippingMethodQuerySet.as_manager()

    class Meta:
        ordering = ["sort_order", "name"]
        constraints = [
            models.CheckConstraint(condition=Q(price__gte=0), name="shipping_price_not_negative"),
            models.CheckConstraint(condition=Q(free_over__isnull=True) | Q(free_over__gt=0),
                                   name="shipping_free_over_positive"),
            models.CheckConstraint(
                condition=Q(estimated_days_min__isnull=True) | Q(estimated_days_max__isnull=True)
                | Q(estimated_days_min__lte=models.F("estimated_days_max")),
                name="shipping_days_min_not_above_max",
            ),
        ]

    def __str__(self):
        return self.name

    def price_for(self, subtotal) -> Decimal:
        """What this method costs for a cart with this subtotal. Checkout uses this, so the rule lives here."""
        if self.free_over is not None and subtotal >= self.free_over:
            return Decimal("0.00")
        return self.price