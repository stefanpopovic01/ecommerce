from django.contrib import admin
from unfold.admin import ModelAdmin, TabularInline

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

# The Django admin is the developer's maintenance tool. Staff work in the dashboard,
# through the staff API, which enforces the same rules (no deleting products or variants,
# stock only changes through logged operations).


# --- Categories -------------------------------------------------------------

@admin.register(Category)
class CategoryAdmin(ModelAdmin):
    list_display = ("name", "parent", "slug", "has_image", "sort_order")
    list_select_related = ("parent",)
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}

    @admin.display(boolean=True, description="Slika")
    def has_image(self, category):
        return bool(category.image)


# --- Products, variants, images ---------------------------------------------

class ProductVariantInline(TabularInline):
    model = ProductVariant
    extra = 1
    fields = ("sku", "price", "compare_at_price", "attributes", "weight_grams", "is_active")
    can_delete = False  # variants are deactivated, never deleted


class ProductImageInline(TabularInline):
    model = ProductImage
    extra = 1
    fields = ("image", "variant", "alt_text", "sort_order")
    max_num = ProductImage.MAX_PER_PRODUCT  # hides "add another" at the limit...

    def get_formset(self, request, obj=None, **kwargs):
        # ...and this refuses a save over it. Without validate_max, max_num only changes
        # what the form shows; a form sent with an 11th row would still be saved.
        return super().get_formset(request, obj, validate_max=True, **kwargs)


@admin.register(Product)
class ProductAdmin(ModelAdmin):
    list_display = ("name", "category", "status", "created_at")
    list_filter = ("status", "category")
    list_select_related = ("category",)
    search_fields = ("name", "slug", "variants__sku")
    prepopulated_fields = {"slug": ("name",)}
    inlines = [ProductVariantInline, ProductImageInline]

    def has_delete_permission(self, request, obj=None):
        return False  # products are archived, never deleted

    def save_formset(self, request, form, formset, change):
        """Variants added here get their inventory row, like variants created through the API."""
        super().save_formset(request, form, formset, change)
        if formset.model is ProductVariant:
            for variant in formset.new_objects:
                Inventory.objects.get_or_create(variant=variant)


# --- Collections ------------------------------------------------------------

class CollectionProductInline(TabularInline):
    model = CollectionProduct
    extra = 1
    fields = ("product", "sort_order")
    autocomplete_fields = ("product",)


@admin.register(Collection)
class CollectionAdmin(ModelAdmin):
    list_display = ("name", "slug", "is_active", "show_on_home", "sort_order")
    list_filter = ("is_active", "show_on_home")
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}
    inlines = [CollectionProductInline]


# --- Stock ------------------------------------------------------------------

@admin.register(Inventory)
class InventoryAdmin(ModelAdmin):
    list_display = ("variant", "quantity", "reserved_quantity", "low_stock_threshold")
    list_select_related = ("variant",)
    search_fields = ("variant__sku",)
    # Stock changes only through the stock endpoints, so every change is logged.
    readonly_fields = ("variant", "quantity", "reserved_quantity")

    def has_add_permission(self, request):
        return False  # inventory rows are created with their variant

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(StockMovement)
class StockMovementAdmin(ModelAdmin):
    list_display = ("variant", "reason", "quantity_change", "reserved_change", "quantity_after",
                    "created_by", "created_at")
    list_filter = ("reason",)
    list_select_related = ("variant", "created_by")
    search_fields = ("variant__sku", "note")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False