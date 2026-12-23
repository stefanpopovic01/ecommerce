from django.conf import settings
from phonenumber_field.serializerfields import PhoneNumberField
from rest_framework import serializers

from .models import Order, OrderEvent, Payment, Shipment
from .serializers import CheckoutAddressSerializer, OrderItemSerializer
from .services import available_actions


# --- Reading --------------------------------------------------------------------------

class StaffOrderListSerializer(serializers.ModelSerializer):
    """One row in the dashboard's order list."""
    customer_name = serializers.SerializerMethodField()
    item_count = serializers.SerializerMethodField()
    is_guest = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = ["id", "order_number", "status", "payment_method", "payment_status", "customer_name",
                  "email", "phone", "grand_total", "item_count", "shipping_method_name", "is_guest",
                  "fiscal_receipt_number", "created_at"]

    def get_customer_name(self, order) -> str:
        return (order.shipping_address or order.billing_address).get("full_name", "")

    def get_item_count(self, order) -> int:
        return sum(item.quantity for item in order.items.all())        # prefetched

    def get_is_guest(self, order) -> bool:
        return order.user_id is None


class OrderStatusCountsSerializer(serializers.Serializer):
    """One field per Order.Status, so the dashboard's types know every key."""
    pending = serializers.IntegerField()
    confirmed = serializers.IntegerField()
    packed = serializers.IntegerField()
    shipped = serializers.IntegerField()
    delivered = serializers.IntegerField()
    cancelled = serializers.IntegerField()
    returned = serializers.IntegerField()


class OrderSummarySerializer(serializers.Serializer):
    """Order counts for the dashboard's tabs (GET /api/staff/orders/summary/)."""
    total = serializers.IntegerField()
    missing_receipt = serializers.IntegerField()
    by_status = OrderStatusCountsSerializer()


class OrderCountValueSerializer(serializers.Serializer):
    """How many orders, and what they add up to (grand totals, VAT included)."""
    orders = serializers.IntegerField()
    value = serializers.DecimalField(max_digits=12, decimal_places=2)


class OrderDaySerializer(OrderCountValueSerializer):
    date = serializers.DateField()


class OrderStatsSerializer(serializers.Serializer):
    """The dashboard's home page numbers (GET /api/staff/orders/stats/). Days are the shop's days."""
    today = OrderCountValueSerializer()
    last_7_days = OrderCountValueSerializer()
    this_month = OrderCountValueSerializer()
    with_couriers = OrderCountValueSerializer(help_text="COD orders shipped or delivered, not marked paid yet.")
    daily = OrderDaySerializer(many=True, help_text="The last 30 days, oldest first, days without orders as 0.")


class OrderEventSerializer(serializers.ModelSerializer):
    created_by = serializers.SerializerMethodField()

    class Meta:
        model = OrderEvent
        fields = ["id", "type", "from_value", "to_value", "note", "created_by", "created_at"]

    def get_created_by(self, event) -> str | None:
        return event.created_by.email if event.created_by else None     # None = customer/system


class ShipmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Shipment
        fields = ["id", "courier", "tracking_number", "status", "cod_amount", "label_url",
                  "shipped_at", "delivered_at", "created_at"]


class PaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payment
        fields = ["id", "provider", "amount", "currency", "status", "created_at", "updated_at"]


class StaffOrderDetailSerializer(serializers.ModelSerializer):
    """Everything about one order, plus which buttons the dashboard should show."""
    items = OrderItemSerializer(many=True)
    events = OrderEventSerializer(many=True)
    shipments = ShipmentSerializer(many=True)
    payments = PaymentSerializer(many=True)
    customer_account = serializers.SerializerMethodField()
    requires_address = serializers.BooleanField(source="shipping_method.requires_address")
    allowed_actions = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = ["id", "order_number", "status", "payment_method", "payment_status",
                  "email", "phone", "customer_account", "shipping_address", "billing_address",
                  "shipping_method_name", "requires_address", "customer_note", "discount_code",
                  "fiscal_receipt_number",
                  "subtotal", "discount_total", "shipping_total", "grand_total", "tax_rate", "tax_total",
                  "currency", "items", "events", "shipments", "payments", "allowed_actions",
                  "created_at", "updated_at"]

    def get_customer_account(self, order) -> str | None:
        return order.user.email if order.user else None

    def get_allowed_actions(self, order) -> list[str]:
        return available_actions(order)


# --- Action input ---------------------------------------------------------------------------

class NoteSerializer(serializers.Serializer):
    """confirm, pack, deliver, mark-paid, mark-refunded: an optional note for the timeline."""
    note = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")


class RequiredNoteSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=1000)


class CancelSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=1000)


class PackSerializer(NoteSerializer):
    fiscal_receipt_number = serializers.CharField(max_length=64, required=False, allow_blank=True, default="",
                                                  help_text="The receipt issued in the fiscal system, if done now.")


class FiscalReceiptSerializer(serializers.Serializer):
    fiscal_receipt_number = serializers.CharField(max_length=64)


class ShipSerializer(NoteSerializer):
    tracking_number = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")


class ReturnSerializer(NoteSerializer):
    restock = serializers.BooleanField(default=True, help_text="False if the goods came back damaged.")


class UpdateDetailsSerializer(serializers.Serializer):
    """The customer called with a change. Send only what changes."""
    phone = PhoneNumberField(region="RS", required=False)
    shipping_address = CheckoutAddressSerializer(required=False)
    billing_address = CheckoutAddressSerializer(required=False)
    customer_note = serializers.CharField(max_length=500, required=False, allow_blank=True)

    def validate_shipping_address(self, value):
        if value["country"] not in getattr(settings, "SHIPPING_COUNTRIES", ["RS"]):
            raise serializers.ValidationError({"country": "We don't deliver to this country."})
        return value

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError("Nothing to change.")
        if "phone" in attrs:
            attrs["phone"] = str(attrs["phone"])
        for field in ("shipping_address", "billing_address"):
            if field in attrs:
                attrs[field] = dict(attrs[field])
        return attrs