from django.conf import settings
from django_countries.serializer_fields import CountryField
from phonenumber_field.serializerfields import PhoneNumberField
from rest_framework import serializers

from .models import Order, OrderItem
from .services import make_guest_token


class CheckoutAddressSerializer(serializers.Serializer):
    """
    An address typed at checkout, stored on the order as a JSON snapshot. Not the same
    thing as a saved address (accounts.AddressSerializer, with label, phone and default
    flags): different names, so the API schema keeps them as two components.
    """
    full_name = serializers.CharField(max_length=256)
    line1 = serializers.CharField(max_length=256)
    line2 = serializers.CharField(max_length=256, required=False, allow_blank=True, default="")
    city = serializers.CharField(max_length=256)
    postal_code = serializers.CharField(max_length=64)
    country = CountryField()


class CheckoutSerializer(serializers.Serializer):
    cart_id = serializers.UUIDField()
    email = serializers.EmailField(required=False, help_text="Required for guests; customers default to their account email.")
    phone = PhoneNumberField(region="RS", required=False, help_text="Required unless the account has a phone. Couriers call before delivery.")
    shipping_method = serializers.UUIDField()
    shipping_address = CheckoutAddressSerializer(required=False, help_text="Required unless the method is in-store pickup.")
    billing_same_as_shipping = serializers.BooleanField(default=True)
    billing_address = CheckoutAddressSerializer(required=False, help_text="Required when billing_same_as_shipping is false, or for pickup.")
    customer_note = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    discount_code = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    expected_total = serializers.DecimalField(max_digits=10, decimal_places=2,
                                              help_text="The grand total the customer was shown (from preview).")

    def validate(self, attrs):
        user = self.context["request"].user
        errors = {}

        # Contact: customers can skip what their account already has.
        if not attrs.get("email"):
            if user.is_authenticated:
                attrs["email"] = user.email
            else:
                errors["email"] = "This field is required."
        if not attrs.get("phone"):
            account_phone = str(getattr(user, "phone", "") or "") if user.is_authenticated else ""
            if account_phone:
                attrs["phone"] = account_phone
            else:
                errors["phone"] = "This field is required."

        shipping = attrs.get("shipping_address")
        allowed = getattr(settings, "SHIPPING_COUNTRIES", ["RS"])
        if shipping and shipping["country"] not in allowed:
            errors["shipping_address"] = {"country": "We don't deliver to this country."}

        # Billing: a copy of shipping by default, its own address otherwise.
        if attrs["billing_same_as_shipping"] and shipping:
            attrs["billing_address"] = dict(shipping)
        elif not attrs.get("billing_address"):
            errors["billing_address"] = "This field is required."

        if errors:
            raise serializers.ValidationError(errors)
        attrs["phone"] = str(attrs["phone"])          # E.164: "+381601234567"
        return attrs


class CheckoutPreviewSerializer(serializers.Serializer):
    cart_id = serializers.UUIDField()
    shipping_method = serializers.UUIDField()
    discount_code = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    email = serializers.EmailField(required=False, allow_blank=True, default="",
                                   help_text="If known, the per-customer limit of the code is checked too.")


class TotalsSerializer(serializers.Serializer):
    """The preview response: what checkout would charge right now."""
    subtotal = serializers.DecimalField(max_digits=10, decimal_places=2)
    discount_total = serializers.DecimalField(max_digits=10, decimal_places=2)
    shipping_total = serializers.DecimalField(max_digits=10, decimal_places=2)
    grand_total = serializers.DecimalField(max_digits=10, decimal_places=2, help_text="Send back as expected_total.")
    tax_rate = serializers.DecimalField(max_digits=5, decimal_places=2)
    tax_total = serializers.DecimalField(max_digits=10, decimal_places=2)
    discount_code = serializers.CharField(allow_null=True, help_text="The applied code, normalised, or null.")


# --- What the customer sees -------------------------------------------------------

class OrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItem
        fields = ["id", "product_name", "sku", "variant_attributes", "image",
                  "unit_price", "quantity", "line_total"]


class OrderSerializer(serializers.ModelSerializer):
    """An order as its customer sees it: checkout response now, order pages in the next step."""
    items = OrderItemSerializer(many=True)

    class Meta:
        model = Order
        fields = ["id", "order_number", "status", "payment_method", "payment_status",
                  "email", "phone", "shipping_address", "billing_address", "shipping_method_name",
                  "customer_note", "discount_code", "subtotal", "discount_total", "shipping_total", "grand_total",
                  "tax_rate", "tax_total", "currency", "items", "created_at"]


class CheckoutOrderSerializer(OrderSerializer):
    """The checkout response: the order, plus the guest's "view your order" token."""
    guest_token = serializers.SerializerMethodField()

    class Meta(OrderSerializer.Meta):
        fields = OrderSerializer.Meta.fields + ["guest_token"]

    def get_guest_token(self, order) -> str | None:
        return make_guest_token(order) if order.user_id is None else None


class OrderListSerializer(serializers.ModelSerializer):
    """One row in "my orders". Reads the prefetched items, so the whole page is 2 queries."""
    item_count = serializers.SerializerMethodField()
    image = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = ["order_number", "status", "payment_status", "grand_total", "currency",
                  "item_count", "image", "created_at"]

    def get_item_count(self, order) -> int:
        return sum(item.quantity for item in order.items.all())

    def get_image(self, order) -> str | None:
        items = order.items.all()
        return (items[0].image or None) if items else None


def mask_email(email):
    """marko@gmail.com -> m***@gmail.com"""
    name, _, domain = email.partition("@")
    return f"{name[:1]}***@{domain}"


class GuestOrderSerializer(OrderSerializer):
    """
    What a guest link shows. The link has no expiry and emails get forwarded, so it
    shows what the guest needs (status, items, totals, where it's going) but not
    how to reach them: no phone, email masked.
    """
    email = serializers.SerializerMethodField()

    class Meta(OrderSerializer.Meta):
        fields = [f for f in OrderSerializer.Meta.fields if f != "phone"]

    def get_email(self, order) -> str:
        return mask_email(order.email)