from django.db import transaction
from rest_framework import serializers

from .models import (
    Category,
    Collection,
    CollectionProduct,
    Inventory,
    Product,
    ProductImage,
    ProductVariant,
    StockMovement,
)
from .serializers import ProductDetailImageSerializer
from .services import add_variant, create_product


# --- Categories -------------------------------------------------------------

class StaffCategorySerializer(serializers.ModelSerializer):
    parent = serializers.PrimaryKeyRelatedField(
        queryset=Category.objects.all(), allow_null=True, required=False
    )
    product_count = serializers.SerializerMethodField()
    # The public_id from the signed upload (same flow as product photos); null removes the picture.
    # Removing or replacing it doesn't delete the file: it may be a product photo in use elsewhere.
    image = serializers.CharField(max_length=255, allow_null=True, required=False)

    class Meta:
        model = Category
        fields = ["id", "name", "slug", "description", "parent", "image", "sort_order",
                  "product_count", "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]

    def get_product_count(self, obj) -> int:
        # Annotated on the viewset's queryset; a category created just now has none yet.
        return getattr(obj, "product_count", 0)

    def to_representation(self, obj):
        data = super().to_representation(obj)
        data["image"] = obj.image.public_id if obj.image else None
        return data

    def validate_image(self, value):
        if value is not None:
            check_uploaded_through_us(value)
        return value

    def save(self, **kwargs):
        category = super().save(**kwargs)
        category.refresh_from_db(fields=["image"])  # turn the stored text back into a Cloudinary image
        return category

    def validate(self, attrs):
        # On PATCH, fields not sent keep their current value.
        name = attrs.get("name", getattr(self.instance, "name", None))
        parent = attrs.get("parent", getattr(self.instance, "parent", None))

        # 1. No loops: a category can't be its own parent or sit under its own descendant.
        if self.instance and parent:
            ancestor = parent
            while ancestor is not None:
                if ancestor.pk == self.instance.pk:
                    raise serializers.ValidationError(
                        {"parent": "A category can't be moved under itself or one of its subcategories."}
                    )
                ancestor = ancestor.parent

        # 2. Name unique within the same parent, ignoring case. The database enforces it too,
        #    but checking here gives a clean 400 instead of an IntegrityError (500).
        siblings = Category.objects.filter(parent=parent, name__iexact=name)
        if self.instance:
            siblings = siblings.exclude(pk=self.instance.pk)
        if siblings.exists():
            raise serializers.ValidationError(
                {"name": "A category with this name already exists at this level."}
            )

        return attrs


class ReorderCategoriesSerializer(serializers.Serializer):
    parent = serializers.PrimaryKeyRelatedField(
        queryset=Category.objects.all(), allow_null=True,
        help_text="The level being reordered: its parent's id, or null for the top level.",
    )
    category_ids = serializers.ListField(
        child=serializers.UUIDField(), allow_empty=False,
        help_text="Every category at that level, in the new order.",
    )

    def validate(self, attrs):
        # All of the level, each once: a partial list would leave the rest with old numbers
        # that could tie with the new ones.
        current = set(Category.objects.filter(parent=attrs["parent"]).values_list("id", flat=True))
        sent = attrs["category_ids"]
        if len(sent) != len(set(sent)) or set(sent) != current:
            raise serializers.ValidationError(
                {"category_ids": "Send every category at this level exactly once, in the new order."}
            )
        return attrs


# --- Products ---------------------------------------------------------------

class StaffCategoryRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name"]


class StaffProductListSerializer(serializers.ModelSerializer):
    """One row in the dashboard's product table. Staff see stock numbers; customers never do."""
    category = StaffCategoryRefSerializer(read_only=True)
    min_price = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    max_price = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    variant_count = serializers.IntegerField(read_only=True)
    available_stock = serializers.SerializerMethodField()
    image = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = ["id", "name", "slug", "status", "category", "min_price", "max_price",
                  "variant_count", "available_stock", "image", "created_at", "updated_at"]

    def get_available_stock(self, obj) -> int:
        return obj.available_stock or 0

    def get_image(self, obj) -> str | None:
        images = getattr(obj, "primary_images", [])
        return images[0].image.public_id if images and images[0].image else None


class StaffVariantSerializer(serializers.ModelSerializer):
    """A variant as staff see it: every variant, active or not, with its stock numbers."""
    quantity = serializers.SerializerMethodField()
    reserved_quantity = serializers.SerializerMethodField()
    available = serializers.SerializerMethodField()
    low_stock_threshold = serializers.SerializerMethodField()

    class Meta:
        model = ProductVariant
        fields = ["id", "sku", "price", "compare_at_price", "attributes", "weight_grams", "is_active",
                  "quantity", "reserved_quantity", "available", "low_stock_threshold"]

    def _inv(self, obj):
        return getattr(obj, "inventory", None)

    def get_quantity(self, obj) -> int:
        inv = self._inv(obj)
        return inv.quantity if inv else 0

    def get_reserved_quantity(self, obj) -> int:
        inv = self._inv(obj)
        return inv.reserved_quantity if inv else 0

    def get_available(self, obj) -> int:
        inv = self._inv(obj)
        return inv.quantity - inv.reserved_quantity if inv else 0

    def get_low_stock_threshold(self, obj) -> int | None:
        inv = self._inv(obj)
        return inv.low_stock_threshold if inv else None


class StaffProductDetailSerializer(serializers.ModelSerializer):
    category = StaffCategoryRefSerializer(read_only=True)
    variants = StaffVariantSerializer(many=True, read_only=True)
    images = ProductDetailImageSerializer(many=True, read_only=True)

    class Meta:
        model = Product
        fields = ["id", "name", "slug", "status", "category", "description", "attributes",
                  "meta_title", "meta_description", "variants", "images", "created_at", "updated_at"]


class VariantInputSerializer(serializers.Serializer):
    """One variant in the create-product request."""
    sku = serializers.CharField(max_length=255)
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    compare_at_price = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, allow_null=True)
    attributes = serializers.DictField(required=False, default=dict)
    weight_grams = serializers.IntegerField(required=False, allow_null=True, min_value=0)
    is_active = serializers.BooleanField(required=False, default=True)
    stock = serializers.IntegerField(required=False, default=0, min_value=0)

    def validate(self, attrs):
        check_compare_at_price(attrs["price"], attrs.get("compare_at_price"))
        return attrs


STARTING_STOCK_NEEDS_PERMISSION = (
    "Starting stock needs the permission to change inventory. Leave it at 0 and receive the goods instead."
)


def may_set_stock(request):
    """
    Starting stock goes on the shelf like a delivery, so it needs the same permission as
    receiving goods. Without it, a catalog-only role could add stock just by creating a variant.
    """
    return request.user.has_perm("catalog.change_inventory")


def check_can_set_stock(request, stock):
    if stock > 0 and not may_set_stock(request):
        raise serializers.ValidationError(STARTING_STOCK_NEEDS_PERMISSION)


def check_can_be_active(status, has_active_variant):
    """Publishing rule: an active product needs at least one active variant to sell."""
    if status == Product.Status.ACTIVE and not has_active_variant:
        raise serializers.ValidationError(
            {"status": "A product needs at least one active variant before it can be active."}
        )


class StaffProductCreateSerializer(serializers.ModelSerializer):
    category = serializers.PrimaryKeyRelatedField(queryset=Category.objects.all(), allow_null=True, required=False)
    variants = VariantInputSerializer(many=True, allow_empty=False)

    class Meta:
        model = Product
        fields = ["name", "slug", "status", "category", "description", "attributes",
                  "meta_title", "meta_description", "variants"]

    def validate_variants(self, variants):
        """
        A problem with one variant is reported on that variant, by its position in the list:
        {"variants": {1: {"sku": ["..."]}}} (only the variants with errors). That's the shape
        DRF itself uses for a variant's own errors (a negative price), so a form reads both
        the same way and can mark the exact input.
        """
        skus = [v["sku"] for v in variants]
        taken = set(ProductVariant.objects.filter(sku__in=skus).values_list("sku", flat=True))
        stock_allowed = may_set_stock(self.context["request"])

        errors = {}
        for index, variant in enumerate(variants):
            error = {}
            if variant["sku"] in taken:
                error["sku"] = ["This SKU is already used by another product."]
            elif variant["sku"] in skus[:index]:
                error["sku"] = ["The same SKU appears earlier in this list."]
            if variant["stock"] > 0 and not stock_allowed:
                error["stock"] = [STARTING_STOCK_NEEDS_PERMISSION]
            if error:
                errors[index] = error

        if errors:
            raise serializers.ValidationError(errors)
        return variants

    def validate(self, attrs):
        check_can_be_active(
            attrs.get("status", Product.Status.DRAFT),
            any(v["is_active"] for v in attrs["variants"]),
        )
        return attrs

    def create(self, validated_data):
        return create_product(**validated_data, user=self.context["request"].user)


class StaffProductUpdateSerializer(serializers.ModelSerializer):
    """Edit the product itself. Variants, stock and images have their own endpoints."""
    category = serializers.PrimaryKeyRelatedField(queryset=Category.objects.all(), allow_null=True, required=False)

    class Meta:
        model = Product
        fields = ["name", "slug", "status", "category", "description", "attributes",
                  "meta_title", "meta_description"]

    def validate(self, attrs):
        if "status" in attrs:
            check_can_be_active(attrs["status"], self.instance.variants.filter(is_active=True).exists())
        return attrs


# --- Variants ---------------------------------------------------------------

def check_compare_at_price(price, compare_at_price):
    if compare_at_price is not None and compare_at_price <= price:
        raise serializers.ValidationError(
            {"compare_at_price": "The original price must be higher than the price."}
        )


class StaffVariantWriteSerializer(serializers.ModelSerializer):
    """
    Create a variant for an existing product (POST, with `product` and optional starting `stock`)
    or edit one (PATCH). Stock can't be changed here: use the stock endpoints, so it's logged.
    """
    product = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all())
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    # No default: not sent means none (add_variant's own default), and the schema doesn't mark it as always sent.
    stock = serializers.IntegerField(write_only=True, required=False, min_value=0)

    class Meta:
        model = ProductVariant
        fields = ["product", "sku", "price", "compare_at_price", "attributes", "weight_grams",
                  "is_active", "stock"]

    def get_fields(self):
        fields = super().get_fields()
        if self.instance is not None:
            # Editing: the variant can't move to another product, and stock has its own endpoints.
            fields["product"].read_only = True
            fields.pop("stock")
        return fields

    def validate_stock(self, stock):
        check_can_set_stock(self.context["request"], stock)
        return stock

    def validate(self, attrs):
        # On PATCH, fields not sent keep their current value.
        price = attrs.get("price", getattr(self.instance, "price", None))
        compare = attrs.get("compare_at_price", getattr(self.instance, "compare_at_price", None))
        check_compare_at_price(price, compare)

        # Don't leave an active product with nothing to sell.
        if self.instance and attrs.get("is_active") is False and self.instance.is_active:
            product = self.instance.product
            others_active = product.variants.filter(is_active=True).exclude(pk=self.instance.pk).exists()
            if product.status == Product.Status.ACTIVE and not others_active:
                raise serializers.ValidationError(
                    {"is_active": "This is the product's last active variant. "
                                  "Set the product to draft or archived first."}
                )
        return attrs

    def create(self, validated_data):
        product = validated_data.pop("product")
        return add_variant(product, user=self.context["request"].user, **validated_data)


# --- Stock ------------------------------------------------------------------

class ReceiveStockSerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=1, help_text="Units that arrived.")
    note = serializers.CharField(required=False, allow_blank=True, default="", max_length=500)


class AdjustStockSerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=0, help_text="The real count on the shelf.")
    note = serializers.CharField(required=False, allow_blank=True, default="", max_length=500)


class ThresholdSerializer(serializers.Serializer):
    low_stock_threshold = serializers.IntegerField(
        min_value=0, max_value=1_000_000,
        help_text="Warn when this many or fewer can still be sold. 0: only when sold out.",
    )


class StockMovementSerializer(serializers.ModelSerializer):
    created_by = serializers.SerializerMethodField()

    class Meta:
        model = StockMovement
        fields = ["id", "reason", "quantity_change", "reserved_change", "quantity_after",
                  "reserved_after", "note", "created_by", "created_at"]

    def get_created_by(self, obj) -> str | None:
        return obj.created_by.email if obj.created_by else None  # None: done by the system


class StaffProductRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = ["id", "name", "slug"]


class StaffStockProductSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = ["id", "name", "slug", "status"]


class StaffStockRowSerializer(StaffVariantSerializer):
    """
    One row of the stock list: the variant exactly as the product page shows it (so the
    same stock dialogs work with it), plus which product it belongs to.
    """
    product = StaffStockProductSerializer(read_only=True)

    class Meta(StaffVariantSerializer.Meta):
        fields = [*StaffVariantSerializer.Meta.fields, "product"]


class LowStockSerializer(serializers.ModelSerializer):
    """A variant that's running out, for the dashboard's 'needs reordering' list."""
    product = StaffProductRefSerializer(read_only=True)
    quantity = serializers.IntegerField(source="inventory.quantity", read_only=True)
    reserved_quantity = serializers.IntegerField(source="inventory.reserved_quantity", read_only=True)
    available = serializers.IntegerField(read_only=True)
    low_stock_threshold = serializers.IntegerField(source="inventory.low_stock_threshold", read_only=True)

    class Meta:
        model = ProductVariant
        fields = ["id", "sku", "attributes", "product", "quantity", "reserved_quantity",
                  "available", "low_stock_threshold"]


# --- Images -----------------------------------------------------------------

IMAGE_FOLDER = "products"  # where signed uploads go in Cloudinary
IMAGE_FORMATS = "jpg,png,webp"  # the only files Cloudinary accepts with our signature (.jpeg counts as jpg)


def check_uploaded_through_us(public_id):
    """Only files uploaded through our signed upload (they land in this folder), not any file in the account."""
    if not public_id.startswith(f"{IMAGE_FOLDER}/"):
        raise serializers.ValidationError(f"Images must be uploaded to the '{IMAGE_FOLDER}' folder.")


class UploadSignatureSerializer(serializers.Serializer):
    """What the browser needs to upload one file straight to Cloudinary."""
    upload_url = serializers.URLField()
    api_key = serializers.CharField()
    timestamp = serializers.IntegerField()
    folder = serializers.CharField()
    allowed_formats = serializers.CharField(help_text="Signed: send it to Cloudinary unchanged.")
    signature = serializers.CharField()


class StaffImageSerializer(serializers.ModelSerializer):
    """
    Attach an uploaded image (POST with `product` and the `public_id` Cloudinary returned),
    or edit one (PATCH alt_text, variant, sort_order). To replace a photo, delete and attach a new one.
    """
    product = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all())
    variant = serializers.PrimaryKeyRelatedField(
        queryset=ProductVariant.objects.all(), allow_null=True, required=False
    )
    # Input only: the model field is `image`, so responses add public_id in to_representation.
    public_id = serializers.CharField(max_length=255, write_only=True)
    sort_order = serializers.IntegerField(min_value=0, required=False)

    class Meta:
        model = ProductImage
        fields = ["id", "product", "variant", "public_id", "alt_text", "sort_order", "created_at"]
        read_only_fields = ["id", "created_at"]

    def get_fields(self):
        fields = super().get_fields()
        if self.instance is not None:  # editing: the file and its product can't change
            fields["product"].read_only = True
            fields.pop("public_id")
        return fields

    def to_representation(self, obj):
        data = super().to_representation(obj)
        data["public_id"] = obj.image.public_id if obj.image else None
        return data

    def validate_public_id(self, value):
        check_uploaded_through_us(value)
        return value

    def validate(self, attrs):
        product = attrs.get("product", getattr(self.instance, "product", None))
        variant = attrs.get("variant", getattr(self.instance, "variant", None))
        if variant is not None and variant.product_id != product.pk:
            raise serializers.ValidationError({"variant": "This variant belongs to a different product."})
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        product = validated_data["product"]
        # Lock the product's row until this transaction ends. Two photos attached at the
        # same moment would otherwise both count 9 and both be saved (11), and both take
        # the same position at the end. The second request now waits for the first.
        Product.objects.select_for_update().filter(pk=product.pk).first()

        gallery = ProductImage.objects.filter(product=product)
        if gallery.count() >= ProductImage.MAX_PER_PRODUCT:
            raise serializers.ValidationError(
                # A list, like every other field error: raised here and not in validate(), a
                # bare string would stay a string.
                {"product": [f"A product can have at most {ProductImage.MAX_PER_PRODUCT} images. "
                             "Delete one before adding another."]}
            )

        validated_data["image"] = validated_data.pop("public_id")
        if "sort_order" not in validated_data:
            # New images go to the end of the gallery.
            last = gallery.order_by("-sort_order").values_list("sort_order", flat=True).first()
            validated_data["sort_order"] = 0 if last is None else last + 1
        image = super().create(validated_data)
        image.refresh_from_db(fields=["image"])  # turn the stored text back into a Cloudinary image
        return image


class ReorderImagesSerializer(serializers.Serializer):
    product = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all())
    image_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=False,
                                      help_text="All of the product's image ids, in the new order.")

    def validate(self, attrs):
        current = set(ProductImage.objects.filter(product=attrs["product"]).values_list("id", flat=True))
        sent = attrs["image_ids"]
        if len(sent) != len(set(sent)) or set(sent) != current:
            raise serializers.ValidationError(
                {"image_ids": "Send every image of this product exactly once, in the new order."}
            )
        return attrs


# --- Collections ------------------------------------------------------------

class StaffCollectionSerializer(serializers.ModelSerializer):
    product_count = serializers.SerializerMethodField()

    class Meta:
        model = Collection
        fields = ["id", "name", "slug", "description", "is_active", "show_on_home", "sort_order",
                  "product_count", "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]

    def get_product_count(self, obj) -> int:
        return getattr(obj, "product_count", 0)


class StaffCollectionProductRefSerializer(serializers.ModelSerializer):
    """A product as a collection lists it: enough to show it, and its status, since the shop
    shows only active products, so a draft in a collection stays out of sight."""
    image = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = ["id", "name", "slug", "status", "image"]

    def get_image(self, obj) -> str | None:
        images = getattr(obj, "primary_images", [])
        return images[0].image.public_id if images and images[0].image else None


class StaffCollectionProductSerializer(serializers.ModelSerializer):
    """One product in a collection, in order."""
    product = StaffCollectionProductRefSerializer(read_only=True)

    class Meta:
        model = CollectionProduct
        fields = ["product", "sort_order"]


class SetCollectionProductsSerializer(serializers.Serializer):
    product_ids = serializers.ListField(
        child=serializers.UUIDField(), allow_empty=True,
        help_text="Every product that should be in the collection, in display order. Replaces the current list.",
    )

    def validate_product_ids(self, ids):
        if len(ids) != len(set(ids)):
            raise serializers.ValidationError("A product appears more than once.")
        found = set(Product.objects.filter(pk__in=ids).values_list("pk", flat=True))
        missing = [str(i) for i in ids if i not in found]
        if missing:
            raise serializers.ValidationError(f"Unknown products: {', '.join(missing)}")
        return ids

class ReorderCollectionsSerializer(serializers.Serializer):
    collection_ids = serializers.ListField(
        child=serializers.UUIDField(), allow_empty=False,
        help_text="Every collection, in the new order.",
    )

    def validate_collection_ids(self, ids):
        # All of them, each once: a partial list would leave the rest with old numbers
        # that could tie with the new ones.
        current = set(Collection.objects.values_list("id", flat=True))
        if len(ids) != len(set(ids)) or set(ids) != current:
            raise serializers.ValidationError("Send every collection exactly once, in the new order.")
        return ids
