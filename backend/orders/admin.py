from django.contrib import admin
from unfold.admin import ModelAdmin, TabularInline

from .models import Order, OrderEvent, OrderItem, Payment, Shipment


class ReadOnlyInline(TabularInline):
    extra = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False


class OrderItemInline(ReadOnlyInline):
    model = OrderItem
    fields = ("product_name", "sku", "variant_attributes", "unit_price", "quantity", "line_total")
    readonly_fields = fields


class OrderEventInline(ReadOnlyInline):
    model = OrderEvent
    fields = ("created_at", "type", "from_value", "to_value", "note", "created_by")
    readonly_fields = fields


class ShipmentInline(ReadOnlyInline):
    model = Shipment
    fields = ("courier", "tracking_number", "status", "cod_amount", "shipped_at", "delivered_at")
    readonly_fields = fields


class PaymentInline(ReadOnlyInline):
    model = Payment
    fields = ("provider", "amount", "status", "created_at", "updated_at")
    readonly_fields = fields


@admin.register(Order)
class OrderAdmin(ModelAdmin):
    """
    Read-only on purpose. Every change to an order has to go through orders/services.py
    (status machine, stock, events); editing a field here would skip all of that.
    Staff work in the dashboard; this is for the developer to look things up.
    """
    list_display = ("order_number", "status", "payment_status", "email", "grand_total", "created_at")
    list_filter = ("status", "payment_status", "payment_method")
    search_fields = ("order_number", "email", "phone")
    list_select_related = ("user",)
    date_hierarchy = "created_at"
    inlines = [OrderItemInline, ShipmentInline, PaymentInline, OrderEventInline]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False                                 # Django then shows a view-only page


    def has_delete_permission(self, request, obj=None):
        return False