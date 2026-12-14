import uuid

from django.db import models
from django.db.models import F, Q
from django.db.models.functions import Upper


class DiscountCode(models.Model):
    """
    A code the customer types at checkout: ZIMA10, BLACKFRIDAY... One per order.
    Once used, it is never deleted (deactivate it instead) and its code/type/value don't change.
    """

    class Type(models.TextChoices):
        PERCENTAGE = "percentage", "Percentage"            # value = 1–100, off the items
        FIXED_AMOUNT = "fixed_amount", "Fixed amount"      # value = RSD off the items
        FREE_SHIPPING = "free_shipping", "Free shipping"   # value = 0, shipping becomes 0

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=50, unique=True)    # stored uppercase, matched case-insensitively
    description = models.CharField(max_length=255, blank=True)   # for staff: "Black Friday, Instagram"
    type = models.CharField(max_length=16, choices=Type.choices)
    value = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    min_order_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    usage_limit = models.PositiveIntegerField(null=True, blank=True)            # NULL = unlimited
    usage_limit_per_email = models.PositiveIntegerField(null=True, blank=True)  # per customer: same mailbox or phone. NULL = unlimited
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(condition=Q(code=Upper("code")), name="discount_code_uppercase"),
            # What "value" means depends on the type: each type gets its own rule.
            models.CheckConstraint(
                condition=(Q(type="percentage", value__gt=0, value__lte=100)
                           | Q(type="fixed_amount", value__gt=0)
                           | Q(type="free_shipping", value=0)),
                name="discount_value_fits_type",
            ),
            models.CheckConstraint(condition=Q(min_order_amount__isnull=True) | Q(min_order_amount__gt=0),
                                   name="discount_min_order_positive"),
            models.CheckConstraint(condition=Q(starts_at__isnull=True) | Q(ends_at__isnull=True)
                                   | Q(starts_at__lt=F("ends_at")), name="discount_starts_before_ends"),
            models.CheckConstraint(condition=Q(usage_limit__isnull=True) | Q(usage_limit__gt=0),
                                   name="discount_usage_limit_positive"),
            models.CheckConstraint(condition=Q(usage_limit_per_email__isnull=True) | Q(usage_limit_per_email__gt=0),
                                   name="discount_per_email_limit_positive"),
        ]

    def save(self, *args, **kwargs):
        self.code = self.code.strip().upper()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.code


class DiscountUsage(models.Model):
    """
    One code used on one order. Counting these (minus cancelled orders) is how usage
    limits work; the email makes per-customer limits work for guests too.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    discount_code = models.ForeignKey(DiscountCode, on_delete=models.PROTECT, related_name="usages")
    order = models.OneToOneField("orders.Order", on_delete=models.CASCADE, related_name="discount_usage")
    email = models.EmailField()                            # lowercase, as the customer typed it: staff see this
    # The same mailbox written one way, for "once per customer" limits:
    # m.arko+popust@gmail.com -> marko@gmail.com (discounts.services.email_key)
    email_key = models.CharField(max_length=254)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["discount_code", "email_key"], name="discount_usage_code_key_idx")]

    def __str__(self):
        return f"{self.discount_code} on {self.order_id}"