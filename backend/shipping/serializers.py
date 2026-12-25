from decimal import Decimal

from rest_framework import serializers

from .couriers import courier_choices
from .models import ShippingMethod


class ShippingMethodSerializer(serializers.ModelSerializer):
    """Public. price_for_cart is only filled when the request has ?subtotal=."""
    price_for_cart = serializers.SerializerMethodField()

    class Meta:
        model = ShippingMethod
        fields = ["id", "name", "description", "estimated_days_min", "estimated_days_max",
                  "price", "free_over", "requires_address", "price_for_cart"]

    def get_price_for_cart(self, method) -> str | None:
        subtotal = self.context.get("subtotal")
        if subtotal is None:
            return None
        return f"{method.price_for(subtotal):.2f}"  # str: see line_total in cart/serializers.py


class StaffShippingMethodSerializer(serializers.ModelSerializer):
    courier = serializers.ChoiceField(choices=courier_choices(), default="manual")

    class Meta:
        model = ShippingMethod
        fields = ["id", "name", "description", "estimated_days_min", "estimated_days_max",
                  "price", "free_over", "requires_address", "courier",
                  "is_active", "sort_order", "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]
        extra_kwargs = {
            "price": {"min_value": Decimal("0")},
            "free_over": {"min_value": Decimal("0.01")},
        }

    def validate(self, attrs):
        # On PATCH only one of the two may be sent, so compare against what's already saved
        low = attrs.get("estimated_days_min", getattr(self.instance, "estimated_days_min", None))
        high = attrs.get("estimated_days_max", getattr(self.instance, "estimated_days_max", None))
        if low is not None and high is not None and low > high:
            raise serializers.ValidationError({"estimated_days_max": "Must be at least estimated_days_min."})
        return attrs

class ReorderShippingMethodsSerializer(serializers.Serializer):
    method_ids = serializers.ListField(
        child=serializers.UUIDField(), allow_empty=False,
        help_text="Every shipping method, switched-off ones included, in the new order.",
    )

    def validate_method_ids(self, ids):
        # All of them, each once: a partial list would leave the rest with old numbers
        # that could tie with the new ones.
        current = set(ShippingMethod.objects.values_list("id", flat=True))
        if len(ids) != len(set(ids)) or set(ids) != current:
            raise serializers.ValidationError("Send every shipping method exactly once, in the new order.")
        return ids


class CourierSerializer(serializers.Serializer):
    """A courier this shop can use for a shipping method."""
    code = serializers.CharField()
    name = serializers.CharField()
