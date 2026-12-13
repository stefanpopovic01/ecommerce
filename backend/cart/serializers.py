from decimal import Decimal

from rest_framework import serializers

from .services import available_for, is_purchasable, max_per_line


# No max_value here: the per-line limit (CART_MAX_QUANTITY_PER_LINE) is checked in
# cart/services.py, where it also covers quantities that add up and merged carts.
class AddItemSerializer(serializers.Serializer):
    variant = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1, default=1)


class UpdateItemSerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=1)


def item_issue(item):
    """What's wrong with this line right now, or None. Stock and availability change after adding."""
    variant = item.variant
    if not is_purchasable(variant):
        return "unavailable"
    available = available_for(variant)
    if available == 0:
        return "out_of_stock"
    if item.quantity > available:
        return "not_enough_stock"
    if item.quantity > max_per_line():
        return "over_limit"      # added before the limit existed or was lowered: checkout refuses it
    return None


class CartItemSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    variant_id = serializers.UUIDField()
    sku = serializers.CharField(source="variant.sku")
    attributes = serializers.DictField(source="variant.attributes")
    product_name = serializers.CharField(source="variant.product.name")
    product_slug = serializers.CharField(source="variant.product.slug")
    image = serializers.SerializerMethodField()
    quantity = serializers.IntegerField()
    unit_price = serializers.DecimalField(source="variant.price", max_digits=10, decimal_places=2)
    compare_at_price = serializers.DecimalField(source="variant.compare_at_price", max_digits=10,
                                                decimal_places=2, allow_null=True)
    price_at_add = serializers.DecimalField(max_digits=10, decimal_places=2)
    price_changed = serializers.SerializerMethodField()
    line_total = serializers.SerializerMethodField()
    available = serializers.SerializerMethodField()
    issue = serializers.SerializerMethodField(
        help_text='null, "unavailable", "out_of_stock", "not_enough_stock" or "over_limit"'
    )

    def get_image(self, item) -> str | None:
        images = getattr(item.variant.product, "primary_images", [])
        return images[0].image.public_id if images and images[0].image else None

    def get_price_changed(self, item) -> bool:
        return item.variant.price != item.price_at_add

    def get_line_total(self, item) -> str:
        # str, not Decimal: DRF only turns Decimals into "1990.00" strings in DecimalFields,
        # a Decimal from a method field would reach the JSON as the float 1990.0
        return f"{item.variant.price * item.quantity:.2f}"

    def get_available(self, item) -> int:
        return available_for(item.variant)

    def get_issue(self, item) -> str | None:
        return item_issue(item)


class CartSerializer(serializers.Serializer):
    """The cart as the customer sees it: always current prices, plus any problems to fix before checkout."""
    id = serializers.UUIDField(allow_null=True)     # checkout sends this back
    token = serializers.CharField(allow_null=True, help_text="Guests only: send it back as X-Cart-Token.")
    items = CartItemSerializer(many=True)
    item_count = serializers.IntegerField()
    subtotal = serializers.DecimalField(max_digits=10, decimal_places=2)
    has_issues = serializers.BooleanField()

    @staticmethod
    def build(cart):
        """Turn a cart (or None) into the response data."""
        if cart is None:
            return {"id": None, "token": None, "items": [], "item_count": 0, "subtotal": "0.00", "has_issues": False}
        items = list(cart.items.all())
        sellable = [i for i in items if item_issue(i) != "unavailable"]
        data = {
            "id": cart.id,
            "token": cart.token if cart.user_id is None else None,
            "items": items,
            "item_count": sum(i.quantity for i in items),
            "subtotal": sum((i.variant.price * i.quantity for i in sellable), Decimal("0.00")),
            "has_issues": any(item_issue(i) for i in items),
        }
        return CartSerializer(data).data