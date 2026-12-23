"""
Numbers for the dashboard's home page: how much was ordered today, this week and this month,
day by day for the last 30 days, and how much cash the couriers are still holding.

Days are the shop's days (TIME_ZONE, Europe/Belgrade), not UTC: an order placed at 00:30 in
Belgrade is 23:30 UTC the day before, and staff would rightly call that "today".
"""
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from .models import Order

S = Order.Status
DAYS = 30

# Cancelled and returned orders aren't sales. Everything else counts from the moment it's placed.
COUNTED = ~Q(status__in=[S.CANCELLED, S.RETURNED])

# Cash on delivery, the parcel left the shop, and nobody marked the money as received yet:
# the courier is holding it (or the customer hasn't paid the courier yet).
WITH_COURIERS = Q(payment_method=Order.PaymentMethod.COD, status__in=[S.SHIPPED, S.DELIVERED],
                  payment_status=Order.PaymentStatus.UNPAID)


def order_stats(now=None):
    """
    `now` is a parameter so tests can pick the moment ("just after midnight") without a
    library that fakes the clock. Two queries, whatever the number of orders.
    """
    shop_tz = timezone.get_default_timezone()
    today = timezone.localdate(now or timezone.now(), shop_tz)

    def midnight(day):
        """The moment a shop day starts. Postgres compares it correctly with UTC timestamps."""
        return datetime.combine(day, time.min, tzinfo=shop_tz)

    tomorrow = midnight(today + timedelta(days=1))
    periods = {
        "today": midnight(today),
        "last_7_days": midnight(today - timedelta(days=6)),     # today and the 6 days before it
        "this_month": midnight(today.replace(day=1)),
    }

    # Query 1: every total at once, a filtered COUNT and SUM per number (as in the summary).
    sums = {}
    for name, start in periods.items():
        in_period = COUNTED & Q(created_at__gte=start, created_at__lt=tomorrow)
        sums[f"{name}_orders"] = Count("pk", filter=in_period)
        sums[f"{name}_value"] = Sum("grand_total", filter=in_period)
    sums["couriers_orders"] = Count("pk", filter=WITH_COURIERS)
    sums["couriers_value"] = Sum("grand_total", filter=WITH_COURIERS)
    totals = Order.objects.aggregate(**sums)

    def pair(name):
        # SUM over no rows is NULL in SQL, so None here; the dashboard wants 0.
        return {"orders": totals[f"{name}_orders"], "value": totals[f"{name}_value"] or Decimal("0")}

    # Query 2: one row per shop day that had orders. TruncDate with the shop's time zone
    # turns each UTC timestamp into its Belgrade date inside the database.
    first_day = today - timedelta(days=DAYS - 1)
    rows = (Order.objects.filter(COUNTED, created_at__gte=midnight(first_day), created_at__lt=tomorrow)
            .annotate(day=TruncDate("created_at", tzinfo=shop_tz))
            .values("day")
            .annotate(orders=Count("pk"), value=Sum("grand_total"))
            .order_by())        # no ORDER BY; we look rows up by day anyway
    by_day = {row["day"]: row for row in rows}

    # Fill the days without orders with zeros, so the chart always gets 30 points, oldest first.
    daily = []
    for offset in range(DAYS):
        day = first_day + timedelta(days=offset)
        row = by_day.get(day)
        daily.append({"date": day, "orders": row["orders"] if row else 0,
                      "value": row["value"] if row else Decimal("0")})

    return {**{name: pair(name) for name in periods}, "with_couriers": pair("couriers"), "daily": daily}
