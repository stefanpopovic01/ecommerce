from rest_framework import serializers
from .models import Product, ProductVariant, ProductImage, Category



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