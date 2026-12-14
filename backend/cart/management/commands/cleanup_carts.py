"""
Tidy up carts nobody is using. Run once a day (cron / scheduler on the server):

    python manage.py cleanup_carts
    python manage.py cleanup_carts --dry-run      # only print what would happen

- guest carts untouched for 30 days      → abandoned
- customer carts untouched for 90 days   → abandoned
- empty guest carts older than 7 days    → deleted (someone added and removed everything)
- abandoned carts older than 180 days    → deleted, with their items

Abandoned carts are never reopened. Everything looks only at active carts, so a customer
who comes back gets a new, empty cart; the old one stays only for statistics until it's deleted.
Converted carts are never touched: they belong to orders.
Carts hold no stock, so none of this frees or changes inventory.
"""
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from cart.models import Cart


class Command(BaseCommand):
    help = "Mark old carts abandoned and delete ones nobody will come back to."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Show what would change, change nothing.")
        parser.add_argument("--guest-days", type=int, default=30)
        parser.add_argument("--customer-days", type=int, default=90)
        parser.add_argument("--empty-days", type=int, default=7)
        parser.add_argument("--delete-after-days", type=int, default=180)

    def handle(self, *args, **options):
        now = timezone.now()
        active = Cart.objects.filter(status=Cart.Status.ACTIVE)
        abandoned = Cart.objects.filter(status=Cart.Status.ABANDONED)

        # The age check is inside the UPDATE/DELETE itself (WHERE updated_at < ...), so a cart
        # touched a moment ago (add_item updates updated_at) is never caught by an old count.
        steps = [
            ("empty guest carts deleted",
             active.filter(user__isnull=True, items__isnull=True,
                           updated_at__lt=now - timedelta(days=options["empty_days"])), "delete"),
            ("guest carts marked abandoned",
             active.filter(user__isnull=True, updated_at__lt=now - timedelta(days=options["guest_days"])), "abandon"),
            ("customer carts marked abandoned",
             active.filter(user__isnull=False, updated_at__lt=now - timedelta(days=options["customer_days"])),
             "abandon"),
            ("old abandoned carts deleted",
             abandoned.filter(updated_at__lt=now - timedelta(days=options["delete_after_days"])), "delete"),
        ]

        with transaction.atomic():
            for label, queryset, kind in steps:
                if options["dry_run"]:
                    count = queryset.count()
                elif kind == "abandon":
                    count = queryset.update(status=Cart.Status.ABANDONED, updated_at=now)
                else:
                    count = Cart.objects.filter(pk__in=queryset.values("pk")).delete()[1].get("cart.Cart", 0)
                self.stdout.write(f"{count} {label}")

        prefix = "Dry run: nothing changed." if options["dry_run"] else "Carts cleaned up."
        self.stdout.write(self.style.SUCCESS(prefix))