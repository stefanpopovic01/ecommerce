import re
from decimal import Decimal

from rest_framework import serializers

from .models import DiscountCode, DiscountUsage
from .services import normalize_code

CODE_PATTERN = re.compile(r"^[A-Z0-9_-]{3,50}$")
LOCKED_AFTER_USE = ("code", "type", "value")


class StaffDiscountCodeSerializer(serializers.ModelSerializer):
    times_used = serializers.IntegerField(read_only=True, help_text="Uses that count: cancelled orders excluded.")
    has_been_used = serializers.BooleanField(
        read_only=True,
        help_text="Used at least once, cancelled orders included: code, type and value are then fixed, "
                  "and the code can't be deleted.",
    )

    class Meta:
        model = DiscountCode
        fields = ["id", "code", "description", "type", "value", "min_order_amount", "starts_at", "ends_at",
                  "usage_limit", "usage_limit_per_email", "is_active", "times_used", "has_been_used",
                  "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]
        extra_kwargs = {
            "value": {"required": False, "min_value": Decimal("0")},
            "min_order_amount": {"min_value": Decimal("0.01")},
            "usage_limit": {"min_value": 1},
            "usage_limit_per_email": {"min_value": 1},
            "code": {"validators": []},      # uniqueness is checked below, after normalising the case
        }

    def validate_code(self, value):
        code = normalize_code(value)
        if not CODE_PATTERN.match(code):
            raise serializers.ValidationError("3–50 characters: letters, digits, - and _ only.")
        taken = DiscountCode.objects.filter(code=code)
        if self.instance is not None:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError("A code with this name already exists.")
        return code

    def validate(self, attrs):
        # On PATCH only some fields arrive: fill the rest from the saved code.
        def current(field):
            return attrs.get(field, getattr(self.instance, field, None))

        if self.instance is not None and self.instance.usages.exists():
            changed = [f for f in LOCKED_AFTER_USE if f in attrs and attrs[f] != getattr(self.instance, f)]
            if changed:
                raise serializers.ValidationError(
                    {f: "Can't be changed after the code has been used. Create a new code instead." for f in changed})

        code_type, value = current("type"), current("value")
        if code_type == DiscountCode.Type.FREE_SHIPPING:
            attrs["value"] = Decimal("0")                      # value means nothing for free shipping
        elif value is None or value <= 0:
            raise serializers.ValidationError({"value": "Required, and more than 0."})
        elif code_type == DiscountCode.Type.PERCENTAGE and value > 100:
            raise serializers.ValidationError({"value": "A percentage can't be more than 100."})

        starts, ends = current("starts_at"), current("ends_at")
        if starts and ends and starts >= ends:
            raise serializers.ValidationError({"ends_at": "Must be after starts_at."})
        return attrs


class DiscountUsageSerializer(serializers.ModelSerializer):
    """One order that used the code."""
    order_number = serializers.CharField(source="order.order_number")
    order_status = serializers.CharField(source="order.status")
    discount_total = serializers.DecimalField(source="order.discount_total", max_digits=10, decimal_places=2)
    grand_total = serializers.DecimalField(source="order.grand_total", max_digits=10, decimal_places=2)

    class Meta:
        model = DiscountUsage
        fields = ["order_number", "order_status", "email", "discount_total", "grand_total", "created_at"]