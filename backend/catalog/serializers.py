from rest_framework import serializers
from .models import Category, Product, ProductImage, ProductVariant


class ProductImageSerializer(serializers.ModelSerializer):
    public_id = serializers.SerializerMethodField()

    class Meta:
        model = ProductImage
        fields = ["id", "public_id", "alt_text"]

    def get_public_id(self, obj):
        return obj.image.public_id if obj.image else None



class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ['name', 'slug']


class ProductListSerializer(serializers.ModelSerializer):

    category = CategorySerializer(read_only=True)
    min_price = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    max_price = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    compare_at_price = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    in_stock = serializers.SerializerMethodField()
    image = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = ["id", "name", "slug", "category", "min_price", "max_price", "compare_at_price", "in_stock", "image"]

    def get_image(self, obj):
        images = getattr(obj, "primary_images", [])
        return ProductImageSerializer(images[0]).data if images else None

    def get_in_stock(self, obj):
        return (obj.available_stock or 0) > 0


# --- Product detail ---------------------------------------------------------

class ParentCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["name", "slug"]


class CategoryWithParentSerializer(serializers.ModelSerializer):
    parent = ParentCategorySerializer(read_only=True)

    class Meta:
        model = Category
        fields = ["name", "slug", "parent"]


class ProductDetailImageSerializer(serializers.ModelSerializer):
    public_id = serializers.SerializerMethodField()

    class Meta:
        model = ProductImage
        fields = ["id", "public_id", "alt_text", "variant_id"]

    def get_public_id(self, obj):
        return obj.image.public_id if obj.image else None


class VariantSerializer(serializers.ModelSerializer):
    in_stock = serializers.SerializerMethodField()
    low_stock = serializers.SerializerMethodField()

    class Meta:
        model = ProductVariant
        fields = ["id", "sku", "price", "compare_at_price", "attributes", "in_stock", "low_stock"]

    def _available(self, obj):
        # A variant without an inventory row counts as 0 available.
        inv = getattr(obj, "inventory", None)
        return inv.quantity - inv.reserved_quantity if inv else 0

    def get_in_stock(self, obj):
        return self._available(obj) > 0

    def get_low_stock(self, obj):
        available = self._available(obj)
        return available > 0 and available <= obj.inventory.low_stock_threshold


class ProductDetailSerializer(serializers.ModelSerializer):
    category = CategoryWithParentSerializer(read_only=True)
    images = ProductDetailImageSerializer(many=True, read_only=True)
    variants = VariantSerializer(source="active_variants", many=True, read_only=True)

    class Meta:
        model = Product
        fields = ["id", "name", "slug", "description", "attributes", "meta_title", "meta_description",
                  "category", "images", "variants"]


# --- Category detail ----------------------------------------------------------

class CategoryDetailSerializer(serializers.ModelSerializer):
    parent = ParentCategorySerializer(read_only=True)

    class Meta:
        model = Category
        fields = ["id", "name", "slug", "description", "parent"]