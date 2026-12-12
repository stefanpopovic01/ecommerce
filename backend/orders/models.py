import secrets
import uuid

from django.conf import settings
from django.db import models
from django.db.models import F, Q

from cart.models import Cart
from catalog.models import ProductVariant
from shipping.models import ShippingMethod, validate_courier

MONEY = {"max_digits": 10, "decimal_places": 2}


class Order(models.Model):
    """
    One placed order. Everything the customer saw at checkout is copied here
    (prices, names, addresses, shipping), so later edits to products or shipping
    methods never change an order that already exists.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"          # placed, nobody looked at it yet
        CONFIRMED = "confirmed", "Confirmed"    # staff checked it / called the customer
        PACKED = "packed", "Packed"
        SHIPPED = "shipped", "Shipped"
        DELIVERED = "delivered", "Delivered"
        CANCELLED = "cancelled", "Cancelled"
        RETURNED = "returned", "Returned"

    class PaymentMethod(models.TextChoices):
        COD = "cod", "Cash on delivery"
        CARD = "card", "Card"                   # Stripe, later

    class PaymentStatus(models.TextChoices):
        UNPAID = "unpaid", "Unpaid"
        PAID = "paid", "Paid"
        REFUNDED = "refunded", "Refunded"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_number = models.CharField(max_length=12, unique=True)
    # The cart this order was placed from. Unique: one cart can never become two orders,
    # and a retried checkout finds the order it already created (see place_order).
    cart = models.OneToOneField(Cart, on_delete=models.SET_NULL, null=True, blank=True, related_name="order")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                             null=True, blank=True, related_name="orders")   # NULL = guest
    email = models.EmailField()
    phone = models.CharField(max_length=128)

    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    payment_method = models.CharField(max_length=16, choices=PaymentMethod.choices, default=PaymentMethod.COD)
    payment_status = models.CharField(max_length=16, choices=PaymentStatus.choices, default=PaymentStatus.UNPAID)

    subtotal = models.DecimalField(**MONEY)
    discount_total = models.DecimalField(**MONEY, default=0)
    shipping_total = models.DecimalField(**MONEY, default=0)
    grand_total = models.DecimalField(**MONEY)
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2)    # PDV %, e.g. 20.00
    tax_total = models.DecimalField(**MONEY)                           # PDV inside grand_total, never added
    currency = models.CharField(max_length=3, default="RSD")

    shipping_address = models.JSONField(default=dict, blank=True)     # {} for in-store pickup
    billing_address = models.JSONField()
    shipping_method = models.ForeignKey(ShippingMethod, on_delete=models.PROTECT, related_name="orders")
    shipping_method_name = models.CharField(max_length=100)
    # discount_code FK comes with the discounts app; the text snapshot is enough until then
    discount_code = models.CharField(max_length=50, blank=True)
    customer_note = models.TextField(blank=True)
    # Number of the fiscal receipt staff issued in the shop's own fiscal system (printed into the box).
    fiscal_receipt_number = models.CharField(max_length=64, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        # Custom permissions matching real jobs; setup_groups hands them to groups.
        permissions = [
            ("manage_orders", "Can confirm, cancel, edit and add notes to orders"),
            ("fulfill_orders", "Can pack, ship, deliver and return orders"),
            ("manage_payments", "Can mark orders paid or refunded"),
        ]
        indexes = [
            models.Index(fields=["user", "-created_at"], name="order_user_created_idx"),
            models.Index(fields=["status", "-created_at"], name="order_status_created_idx"),
            models.Index(fields=["email"], name="order_email_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=Q(subtotal__gte=0) & Q(discount_total__gte=0) & Q(shipping_total__gte=0)
                & Q(grand_total__gte=0) & Q(tax_total__gte=0),
                name="order_money_not_negative",
            ),
            models.CheckConstraint(condition=Q(discount_total__lte=F("subtotal")),
                                   name="order_discount_not_above_subtotal"),
            models.CheckConstraint(
                condition=Q(grand_total=F("subtotal") - F("discount_total") + F("shipping_total")),
                name="order_grand_total_adds_up",
            ),
            models.CheckConstraint(condition=Q(tax_total__lte=F("grand_total")),
                                   name="order_tax_not_above_total"),
        ]

    def __str__(self):
        return self.order_number


class OrderItem(models.Model):
    """One line of an order, frozen at checkout. variant is kept for stock and reports, not for display."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    variant = models.ForeignKey(ProductVariant, on_delete=models.PROTECT, related_name="order_items")
    product_name = models.CharField(max_length=255)
    sku = models.CharField(max_length=255)
    variant_attributes = models.JSONField(default=dict, blank=True)
    image = models.CharField(max_length=255, blank=True)              # primary image public_id
    unit_price = models.DecimalField(**MONEY)
    quantity = models.PositiveIntegerField()
    line_total = models.DecimalField(**MONEY)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gt=0), name="order_item_quantity_positive"),
            models.CheckConstraint(condition=Q(unit_price__gte=0), name="order_item_price_not_negative"),
            models.CheckConstraint(condition=Q(line_total=F("unit_price") * F("quantity")),
                                   name="order_item_line_total_adds_up"),
        ]

    def __str__(self):
        return f"{self.quantity}× {self.sku}"


class OrderEvent(models.Model):
    """The order's timeline: every status/payment change, shipment and staff note, in order."""

    class Type(models.TextChoices):
        STATUS_CHANGED = "status_changed", "Status changed"
        PAYMENT_CHANGED = "payment_changed", "Payment changed"
        SHIPMENT_CREATED = "shipment_created", "Shipment created"
        NOTE = "note", "Note"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="events")
    type = models.CharField(max_length=20, choices=Type.choices)
    from_value = models.CharField(max_length=16, blank=True)
    to_value = models.CharField(max_length=16, blank=True)
    note = models.TextField(blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                   null=True, blank=True, related_name="order_events")   # NULL = customer/system
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]
        indexes = [models.Index(fields=["order", "created_at"], name="order_event_order_created_idx")]

    def __str__(self):
        return f"{self.order_id} {self.type} {self.from_value}→{self.to_value}"


def new_idempotency_key():
    return secrets.token_hex(32)


class Payment(models.Model):
    """
    One attempt to get paid. COD: created at checkout as pending, succeeded when
    staff mark the order paid. Stripe later adds rows with provider="stripe".
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCEEDED = "succeeded", "Succeeded"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"
        PARTIALLY_REFUNDED = "partially_refunded", "Partially refunded"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="payments")
    provider = models.CharField(max_length=20)                         # "cod", later "stripe"
    provider_charge_id = models.CharField(max_length=255, blank=True)  # empty for COD
    idempotency_key = models.CharField(max_length=64, unique=True, default=new_idempotency_key)
    amount = models.DecimalField(**MONEY)
    currency = models.CharField(max_length=3, default="RSD")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gte=0), name="payment_amount_not_negative"),
            models.UniqueConstraint(fields=["provider", "provider_charge_id"],
                                    condition=~Q(provider_charge_id=""), name="unique_provider_charge"),
        ]

    def __str__(self):
        return f"{self.provider} {self.amount} {self.status}"


class Shipment(models.Model):
    """A package handed to a courier. The courier field picks the provider in shipping/couriers.py."""

    class Status(models.TextChoices):
        CREATED = "created", "Created"
        IN_TRANSIT = "in_transit", "In transit"
        DELIVERED = "delivered", "Delivered"
        RETURNED = "returned", "Returned"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="shipments")
    courier = models.CharField(max_length=30, validators=[validate_courier])
    tracking_number = models.CharField(max_length=64, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.CREATED)
    cod_amount = models.DecimalField(**MONEY, default=0)              # otkupnina; 0 if already paid
    label_url = models.URLField(max_length=500, blank=True)
    raw_response = models.JSONField(default=dict, blank=True)
    shipped_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.CheckConstraint(condition=Q(cod_amount__gte=0), name="shipment_cod_not_negative"),
            models.UniqueConstraint(fields=["courier", "tracking_number"],
                                    condition=~Q(tracking_number=""), name="unique_courier_tracking"),
        ]

    def __str__(self):
        return f"{self.courier} {self.tracking_number or '(no tracking yet)'}"