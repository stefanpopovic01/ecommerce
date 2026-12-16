import uuid
from django.db import models
from django.conf import settings
from django.db.models import F, Q
from django.db.models.functions import Lower
from django.core.exceptions import ValidationError

from cloudinary.models import CloudinaryField

from accounts.models import User

class Category(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    parent = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, related_name="children")
    name = models.CharField(max_length=128) 
    slug = models.SlugField(max_length=128, unique=True)
    description = models.TextField(blank=True)
    # Optional picture for the category tiles on the homepage. No alt text: the tile's link
    # text is the category name, so the picture is decoration (alt="").
    image = CloudinaryField("image", folder="products", blank=True, null=True)
    sort_order = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "name"]
        verbose_name_plural = "categories"        
        constraints = [
            models.UniqueConstraint(
                Lower("name"), "parent",
                name="unique_category_name_per_parent",
                nulls_distinct=False,
            ),
        ]

    def __str__(self):
        return self.name



class Product(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, blank=True, null=True, related_name="products")
    name = models.CharField(max_length=255) 
    slug = models.SlugField(max_length=128, unique=True)
    description = models.TextField(blank=True)
    collections = models.ManyToManyField("Collection", through="CollectionProduct", related_name="products", blank=True)

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        ACTIVE = "active", "Active"
        ARCHIVED = "archived", "Archived"

    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT)
    attributes = models.JSONField(default=dict, blank=True)
    meta_title = models.CharField(max_length=128, blank=True)
    meta_description = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "-created_at"], name="product_status_created_idx"),
        ]

    def __str__(self):
        return self.name



class ProductVariant(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="variants")
    sku = models.CharField(max_length=255, unique=True)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    compare_at_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    attributes = models.JSONField(default=dict, blank=True)
    weight_grams = models.PositiveIntegerField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.CheckConstraint(
                condition=Q(price__gte=0),
                name="variant_price_non_negative",
            ),
            models.CheckConstraint(
                condition=Q(compare_at_price__isnull=True) | Q(compare_at_price__gt=F("price")),
                name="variant_compare_at_price_gt_price",
            ),
        ]

    def __str__(self):
        return self.sku



class Inventory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    variant = models.OneToOneField(ProductVariant, on_delete=models.CASCADE, related_name="inventory")
    quantity = models.PositiveIntegerField(default=0)
    reserved_quantity = models.PositiveIntegerField(default=0)
    low_stock_threshold = models.PositiveIntegerField(default=5) # Only x left - low-stock alerts.
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        verbose_name_plural = "inventory"
        constraints = [
            models.CheckConstraint(
                condition=Q(reserved_quantity__lte=F("quantity")),
                name="inventory_reserved_lte_quantity",
            ),
        ]

    def __str__(self):
        return f"{self.variant.sku}: {self.quantity}"



class ProductImage(models.Model):
    # A product page shows every photo; more than this is a slip (the same folder uploaded
    # twice), not a gallery, and each one is stored on the client's Cloudinary account.
    MAX_PER_PRODUCT = 10

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="images")
    variant = models.ForeignKey(ProductVariant, on_delete=models.SET_NULL, null=True, blank=True, related_name="images")
    image = CloudinaryField("image", folder="products")
    alt_text = models.CharField(max_length=255, blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "created_at"]

    def __str__(self):
        return f"{self.product.name} #{self.sort_order}"

    def clean(self):
        if self.variant_id and self.variant.product_id != self.product_id:
            raise ValidationError({"variant": "This variant belongs to a different product."})



class StockMovement(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    variant = models.ForeignKey(ProductVariant, on_delete=models.PROTECT, related_name="stock_movements")
    quantity_change = models.IntegerField(default=0)
    reserved_change = models.IntegerField(default=0)
    quantity_after = models.IntegerField()
    reserved_after = models.IntegerField()

    class Reason(models.TextChoices):
        RECEIVED = 'received', 'Received'
        SALE = 'sale', 'Sale'
        RESERVATION = 'reservation', 'Reservation'
        RELEASE = 'release', 'Release'
        RETURN = 'return', 'Return'
        CORRECTION = 'correction', 'Correction'

    reason = models.CharField(max_length=16, choices=Reason.choices)
    order = models.ForeignKey("orders.Order", on_delete=models.PROTECT, null=True, blank=True,
                          related_name="stock_movements")   # which order caused it, if any
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
    null=True, blank=True, related_name="stock_movements")
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["variant", "-created_at"], name="stockmove_variant_created_idx"),
        ]

    def __str__(self):
        return f"{self.variant_id} {self.reason} {self.quantity_change:+}"


class Collection(models.Model):
    """A hand-picked group of products: "Letnja kolekcija", "Pokloni za nju"."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=128)
    slug = models.SlugField(max_length=128, unique=True)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    # Off by default: a collection made for a campaign or a menu shouldn't land on the
    # homepage just because it exists. Home rows follow sort_order, like everywhere else.
    show_on_home = models.BooleanField(default=False)
    sort_order = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "name"]

    def __str__(self):
        return self.name


class CollectionProduct(models.Model):
    """A product's place in a collection; sort_order is its position on the collection page."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    collection = models.ForeignKey(Collection, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="collection_items")
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["sort_order"]
        constraints = [
            models.UniqueConstraint(fields=["collection", "product"], name="unique_product_per_collection"),
        ]