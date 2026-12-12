"""
Create or update the staff groups and their permissions.

    python manage.py setup_groups

Safe to run any number of times: each group ends up with exactly the permissions listed here
(permissions added by hand in the admin are removed). Run it after `migrate` on every new
client's server, and again whenever this list changes.

When a new app adds models (cart, orders...), add their permissions here.
"""
from django.contrib.auth.models import Group, Permission
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

# The catalog's day-to-day work, shared by the groups below.
CATALOG_EDITING = [
    "catalog.view_category", "catalog.add_category", "catalog.change_category", "catalog.delete_category",
    "catalog.view_product", "catalog.add_product", "catalog.change_product",
    "catalog.view_productvariant", "catalog.add_productvariant", "catalog.change_productvariant",
    "catalog.view_productimage", "catalog.add_productimage", "catalog.change_productimage",
    "catalog.delete_productimage",
    "catalog.view_collection", "catalog.add_collection", "catalog.change_collection",
    "catalog.delete_collection",
]

STOCK_WORK = [
    "catalog.view_product", "catalog.view_productvariant", "catalog.view_category",
    "catalog.view_inventory", "catalog.change_inventory",
    "catalog.view_stockmovement",
]

ORDERS_VIEW = ["orders.view_order"]

GROUPS = {
    # The client's owner or manager: everything staff can do, plus managing other staff.
    "Administrator": [
        *CATALOG_EDITING,
        *STOCK_WORK,
        "accounts.view_user", "accounts.add_user", "accounts.change_user",
        "shipping.view_shippingmethod", "shipping.add_shippingmethod", "shipping.change_shippingmethod",
        *ORDERS_VIEW, "orders.manage_orders", "orders.fulfill_orders", "orders.manage_payments",
        "discounts.view_discountcode", "discounts.add_discountcode", "discounts.change_discountcode",
        "discounts.delete_discountcode",
    ],
    # Adds and edits products, prices, photos, categories and collections. Sees stock, can't change it.
    "Katalog": [
        *CATALOG_EDITING,
        "catalog.view_inventory",
    ],
    # Receives deliveries, corrects stock, packs and ships orders, handles returned packages.
    "Magacin": [
        *STOCK_WORK,
        *ORDERS_VIEW, "orders.fulfill_orders",
    ],
    # Customer support: answers questions, confirms orders by phone, cancels, edits addresses.
    "Podrška": [
        "accounts.view_user",
        "catalog.view_product", "catalog.view_productvariant", "catalog.view_inventory",
        "shipping.view_shippingmethod",
        *ORDERS_VIEW, "orders.manage_orders",
    ],
}


class Command(BaseCommand):
    help = "Create or update the staff groups and their permissions."

    def handle(self, *args, **options):
        with transaction.atomic():
            for group_name, perm_names in GROUPS.items():
                permissions = self.find_permissions(set(perm_names))
                group, created = Group.objects.get_or_create(name=group_name)
                group.permissions.set(permissions)
                action = "Created" if created else "Updated"
                self.stdout.write(f"{action} {group_name}: {len(permissions)} permissions")

        self.stdout.write(self.style.SUCCESS("Staff groups are up to date."))

    def find_permissions(self, perm_names):
        """Turn "app.codename" strings into Permission objects; fail loudly on any typo."""
        found = []
        missing = []
        for name in sorted(perm_names):
            app_label, codename = name.split(".")
            perm = Permission.objects.filter(content_type__app_label=app_label, codename=codename).first()
            if perm is None:
                missing.append(name)
            else:
                found.append(perm)
        if missing:
            raise CommandError(
                f"Unknown permissions: {', '.join(missing)}. Typo, or did you forget to run migrate?"
            )
        return found