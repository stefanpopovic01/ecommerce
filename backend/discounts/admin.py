from django.contrib import admin
from unfold.admin import ModelAdmin, TabularInline

from .models import DiscountCode, DiscountUsage


class DiscountUsageInline(TabularInline):
    model = DiscountUsage
    fields = ("order", "email", "created_at")
    readonly_fields = fields
    extra = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(DiscountCode)
class DiscountCodeAdmin(ModelAdmin):
    """For looking things up. Staff manage codes in the dashboard, where the rules are enforced."""
    list_display = ("code", "type", "value", "is_active", "starts_at", "ends_at", "usage_limit", "created_at")
    list_filter = ("type", "is_active")
    search_fields = ("code", "description")
    inlines = [DiscountUsageInline]

    def get_readonly_fields(self, request, obj=None):
        if obj is not None and obj.usages.exists():
            return ("code", "type", "value")          # same rule as the staff API
        return ()