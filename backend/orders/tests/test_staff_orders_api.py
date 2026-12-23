"""
Step 7b: the staff order API.
"""
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth.models import Permission
from django.utils import timezone

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Inventory, Product
from catalog.services import create_product
from orders import services
from orders.models import Order
from orders.services import place_order
from orders.stats import order_stats
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def no_open_order_limit(settings):
    """These tests place many orders for one customer (one phone number); the limit is tested in test_fake_orders.py."""
    settings.CHECKOUT_MAX_OPEN_ORDERS = 100

URL = "/api/staff/orders/"
D = Decimal
ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def shop():
    majica = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE, variants=[
        {"sku": "MAJ-M", "price": D("1990.00"), "stock": 50},
    ]).variants.get()
    duks = create_product(name="Duks", slug="duks", status=Product.Status.ACTIVE, variants=[
        {"sku": "DUKS-L", "price": D("4490.00"), "stock": 50},
    ]).variants.get()
    delivery = ShippingMethod.objects.create(name="Dostava na adresu", price=D("450.00"))
    pickup = ShippingMethod.objects.create(name="Lično preuzimanje", price=D("0.00"), requires_address=False)
    return {"majica": majica, "duks": duks, "delivery": delivery, "pickup": pickup}


@pytest.fixture
def place(shop):
    def _place(variant="majica", method="delivery", name="Marko Petrović", email="kupac@example.com", user=None):
        cart = Cart.objects.create(user=user) if user else Cart.objects.create(token=new_cart_token())
        v = shop[variant]
        CartItem.objects.create(cart=cart, variant=v, quantity=1, price_at_add=v.price)
        m = shop[method]
        address = {**ADDRESS, "full_name": name}
        order, _ = place_order(cart_id=cart.pk, user=user, cart_token=cart.token, email=email,
                               phone="+381601234567", shipping_method_id=m.pk,
                               shipping_address=address if m.requires_address else {}, billing_address=address,
                               expected_total=v.price + m.price)
        return order
    return _place


@pytest.fixture
def staff_with(make_user, client_for):
    """staff_with("view_order", "manage_orders") -> (client, user) with those orders permissions."""
    counter = iter(range(1000))

    def _make(*codenames):
        user = make_user(email=f"staff{next(counter)}@example.com", is_staff=True)
        user.user_permissions.set(Permission.objects.filter(content_type__app_label="orders",
                                                            codename__in=codenames))
        return client_for(user), user
    return _make


@pytest.fixture
def admin(staff_with):
    client, _ = staff_with("view_order", "manage_orders", "fulfill_orders", "manage_payments")
    return client


def detail(order):
    return f"{URL}{order.order_number}/"


# --- Who can read --------------------------------------------------------------------------

def test_reading_needs_staff_and_view_permission(place, client_for, customer, staff_with):
    order = place()
    assert client_for(customer).get(URL).status_code == 403
    client, _ = staff_with()
    assert client.get(URL).status_code == 403
    client, _ = staff_with("view_order")
    assert client.get(URL).status_code == 200
    assert client.get(detail(order)).status_code == 200


# --- List and filters ------------------------------------------------------------------------

def test_list_shows_every_order_newest_first(place, admin):
    first, second = place(name="Ana Jović"), place(name="Petar Ilić")
    rows = admin.get(URL).data["results"]
    assert [r["order_number"] for r in rows] == [second.order_number, first.order_number]
    assert rows[0]["customer_name"] == "Petar Ilić"
    assert (rows[0]["item_count"], rows[0]["is_guest"], rows[0]["grand_total"]) == (1, True, "2440.00")


@pytest.mark.parametrize("query, expected", [
    ("search=ana", ["ana"]),                        # customer name, any case
    ("search=petar@example.com", ["petar"]),        # email
    ("search=DUKS", ["petar"]),                     # SKU of an item in the order
    ("status=confirmed", ["ana"]),
    ("is_guest=false", ["petar"]),
])
def test_filters(place, admin, make_user, query, expected):
    ana = place(name="Ana Jović", email="ana@example.com")
    petar = place(variant="duks", name="Petar Ilić", email="petar@example.com",
                  user=make_user(email="petar@example.com"))
    services.confirm_order(ana, by=None)
    by_name = {"ana": ana.order_number, "petar": petar.order_number}

    rows = admin.get(f"{URL}?{query}").data["results"]

    assert sorted(r["order_number"] for r in rows) == sorted(by_name[n] for n in expected)


def test_search_by_part_of_order_number(place, admin):
    order = place()
    place()
    rows = admin.get(f"{URL}?search={order.order_number[3:7].lower()}").data["results"]
    assert order.order_number in [r["order_number"] for r in rows]


def test_date_filter(place, admin):
    old, new = place(), place()
    Order.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=10))
    since = (timezone.localdate() - timedelta(days=1)).isoformat()
    rows = admin.get(f"{URL}?created_from={since}").data["results"]
    assert [r["order_number"] for r in rows] == [new.order_number]


def test_date_filter_uses_the_shops_days_not_utc(place, admin):
    """00:30 on 14 December in Belgrade is still 13 December in UTC: the shop counts it on the 14th."""
    order = place()
    Order.objects.filter(pk=order.pk).update(created_at=datetime(2026, 12, 13, 23, 30, tzinfo=UTC))

    def listed(query):
        return [r["order_number"] for r in admin.get(f"{URL}?{query}").data["results"]]

    assert listed("created_from=2026-12-14&created_to=2026-12-14") == [order.order_number]
    assert listed("created_to=2026-12-13") == []


def test_list_query_count(place, admin, django_assert_num_queries):
    for _ in range(5):
        place()
    # 3 staff permission queries + count + orders + their items
    with django_assert_num_queries(6):
        admin.get(URL)


# --- Detail --------------------------------------------------------------------------------

def test_detail_has_timeline_and_allowed_actions(place, admin, staff_with):
    order = place()
    _, staff_user = staff_with("manage_orders")
    services.confirm_order(order, by=staff_user, note="Pozvan kupac")

    data = admin.get(detail(order)).data

    assert [e["to_value"] for e in data["events"]] == ["pending", "confirmed"]
    assert data["events"][1]["created_by"] == staff_user.email
    assert data["events"][0]["created_by"] is None                   # placed by the customer
    assert data["allowed_actions"] == ["pack", "cancel", "edit", "note"]
    assert data["phone"] == "+381601234567"                           # staff see everything
    assert data["payments"][0]["status"] == "pending"


def test_allowed_actions_for_pickup_and_paid_orders(place, admin):
    pickup = place(method="pickup")
    services.confirm_order(pickup, by=None)
    services.pack_order(pickup, by=None)
    assert admin.get(detail(pickup)).data["allowed_actions"] == ["deliver", "cancel", "fiscal_receipt", "note"]  # no "ship"

    shipped = place()
    services.confirm_order(shipped, by=None)
    services.pack_order(shipped, by=None)
    services.ship_order(shipped, by=None, tracking_number="DE1")
    assert admin.get(detail(shipped)).data["allowed_actions"] == ["deliver", "return", "mark_paid", "fiscal_receipt",
                                                                  "note"]


def test_detail_query_count(place, admin, django_assert_num_queries):
    order = place()
    services.confirm_order(order, by=None)
    # 3 staff permission queries + order (with user, method) + items + shipments + payments + events
    with django_assert_num_queries(8):
        admin.get(detail(order))


def test_unknown_order_is_404(admin):
    assert admin.get(f"{URL}SR-XXXXXX/").status_code == 404


# --- Actions through the API ----------------------------------------------------------------

def test_full_flow_through_the_api(place, admin):
    order = place()
    assert admin.post(detail(order) + "confirm/", {"note": "Potvrđeno telefonom"}, format="json").status_code == 200
    assert admin.post(detail(order) + "pack/").status_code == 200
    response = admin.post(detail(order) + "ship/", {"tracking_number": "DE123456789RS"}, format="json")
    assert response.status_code == 200
    assert response.data["shipments"][0]["tracking_number"] == "DE123456789RS"
    assert response.data["shipments"][0]["cod_amount"] == "2440.00"
    assert admin.post(detail(order) + "deliver/").status_code == 200
    response = admin.post(detail(order) + "mark-paid/")

    assert (response.data["status"], response.data["payment_status"]) == ("delivered", "paid")
    assert response.data["allowed_actions"] == ["return", "fiscal_receipt", "note"]


def test_refund_through_the_api(place, admin):
    order = place()
    for path in ("confirm/", "pack/"):
        admin.post(detail(order) + path)
    admin.post(detail(order) + "ship/", {"tracking_number": "DE123456789RS"}, format="json")
    admin.post(detail(order) + "deliver/")
    admin.post(detail(order) + "mark-paid/")

    refused = admin.post(detail(order) + "mark-refunded/")                     # delivered, not returned
    assert (refused.status_code, refused.data["code"]) == (409, "not_returned")

    returned = admin.post(detail(order) + "return/", {"note": "Odustao"}, format="json").data
    assert "mark_refunded" in returned["allowed_actions"]
    response = admin.post(detail(order) + "mark-refunded/", {"note": "Uplaćeno na račun kupca"}, format="json")

    assert response.status_code == 200
    assert response.data["payment_status"] == "refunded"
    assert response.data["payments"][0]["status"] == "refunded"
    assert "mark_refunded" not in response.data["allowed_actions"]
    assert response.data["events"][-1]["note"] == "Uplaćeno na račun kupca"

    again = admin.post(detail(order) + "mark-refunded/")                       # already refunded
    assert (again.status_code, again.data["code"]) == (409, "invalid_payment_change")


@pytest.mark.parametrize("path, permission", [
    ("confirm/", "manage_orders"),
    ("cancel/", "manage_orders"),
    ("notes/", "manage_orders"),
    ("pack/", "fulfill_orders"),
    ("mark-paid/", "manage_payments"),
    ("mark-refunded/", "manage_payments"),
])
def test_each_action_needs_its_own_permission(place, staff_with, path, permission):
    order = place()
    others = {"manage_orders", "fulfill_orders", "manage_payments"} - {permission}
    client, _ = staff_with("view_order", *others)               # everything except the one needed
    assert client.post(detail(order) + path, {"reason": "x", "note": "x"}, format="json").status_code == 403


def test_impossible_move_is_409_with_code(place, admin):
    order = place()
    response = admin.post(detail(order) + "pack/")              # pending can't be packed
    assert (response.status_code, response.data["code"]) == (409, "invalid_transition")


def test_cancel_needs_a_reason_and_returns_stock(place, admin, shop):
    order = place()
    assert admin.post(detail(order) + "cancel/", {}, format="json").status_code == 400
    response = admin.post(detail(order) + "cancel/", {"reason": "Kupac odustao"}, format="json")
    assert response.data["status"] == "cancelled"
    assert Inventory.objects.get(variant=shop["majica"]).quantity == 50


def test_ship_without_tracking_is_400(place, admin):
    order = place()
    services.confirm_order(order, by=None)
    services.pack_order(order, by=None)
    response = admin.post(detail(order) + "ship/", {}, format="json")
    assert (response.status_code, response.data["code"]) == (400, "courier_error")


def test_return_without_restock(place, admin, shop):
    order = place()
    services.confirm_order(order, by=None)
    services.pack_order(order, by=None)
    services.ship_order(order, by=None, tracking_number="DE9")
    response = admin.post(detail(order) + "return/", {"restock": False, "note": "Oštećeno"}, format="json")
    assert response.data["status"] == "returned"
    assert Inventory.objects.get(variant=shop["majica"]).quantity == 49


def test_note_must_not_be_empty(place, admin):
    order = place()
    assert admin.post(detail(order) + "notes/", {"note": ""}, format="json").status_code == 400
    response = admin.post(detail(order) + "notes/", {"note": "Isporuka posle 17h"}, format="json")
    assert response.data["events"][-1]["note"] == "Isporuka posle 17h"


# --- Editing details -------------------------------------------------------------------------

def test_edit_phone_and_address(place, admin):
    order = place()
    response = admin.patch(detail(order) + "details/", {
        "phone": "064 111 2233",
        "shipping_address": {**ADDRESS, "line1": "Bulevar oslobođenja 10"},
    }, format="json")

    assert response.status_code == 200, response.data
    assert response.data["phone"] == "+381641112233"
    assert response.data["shipping_address"]["line1"] == "Bulevar oslobođenja 10"


@pytest.mark.parametrize("payload", [
    {},                                                          # nothing to change
    {"phone": "123"},
    {"shipping_address": {**ADDRESS, "country": "DE"}},
    {"shipping_address": {**ADDRESS, "city": ""}},
])
def test_edit_validation(place, admin, payload):
    assert admin.patch(detail(place()) + "details/", payload, format="json").status_code == 400


def test_edit_after_packing_is_409(place, admin):
    order = place()
    services.confirm_order(order, by=None)
    services.pack_order(order, by=None)
    response = admin.patch(detail(order) + "details/", {"phone": "064 111 2233"}, format="json")
    assert (response.status_code, response.data["code"]) == (409, "not_editable")


# --- Fiscal receipt number ------------------------------------------------------------------

def test_receipt_number_given_when_packing(place, admin):
    order = place()
    services.confirm_order(order, by=None)
    response = admin.post(detail(order) + "pack/", {"fiscal_receipt_number": "ABCD1234-ABCD1234-100"}, format="json")
    assert response.status_code == 200
    assert response.data["fiscal_receipt_number"] == "ABCD1234-ABCD1234-100"
    assert response.data["events"][-1]["note"] == "Fiskalni račun: ABCD1234-ABCD1234-100"


def test_receipt_number_added_later_and_corrected(place, admin):
    order = place()
    services.confirm_order(order, by=None)
    services.pack_order(order, by=None)

    admin.post(detail(order) + "fiscal-receipt/", {"fiscal_receipt_number": "ABC-100"}, format="json")
    response = admin.post(detail(order) + "fiscal-receipt/", {"fiscal_receipt_number": "ABC-101"}, format="json")

    assert response.data["fiscal_receipt_number"] == "ABC-101"
    assert response.data["events"][-1]["note"] == "Fiskalni račun: ABC-101 (ranije ABC-100)"


def test_receipt_number_not_before_packing(place, admin):
    order = place()
    response = admin.post(detail(order) + "fiscal-receipt/", {"fiscal_receipt_number": "ABC-100"}, format="json")
    assert (response.status_code, response.data["code"]) == (409, "not_packed")


def test_receipt_number_needs_fulfill_permission(place, staff_with):
    order = place()
    services.confirm_order(order, by=None)
    services.pack_order(order, by=None)
    client, _ = staff_with("view_order", "manage_orders", "manage_payments")
    response = client.post(detail(order) + "fiscal-receipt/", {"fiscal_receipt_number": "X"}, format="json")
    assert response.status_code == 403


def test_filter_orders_missing_a_receipt(place, admin):
    pending, packed, done = place(), place(), place()
    for order in (packed, done):
        services.confirm_order(order, by=None)
        services.pack_order(order, by=None)
    services.set_fiscal_receipt(done, by=None, fiscal_receipt_number="ABC-100")

    rows = admin.get(f"{URL}?missing_receipt=true").data["results"]

    assert [r["order_number"] for r in rows] == [packed.order_number]     # not pending, not the one with a number

# --- Summary (the dashboard's tab counts) ---------------------------------------------------

SUMMARY = URL + "summary/"


def test_summary_counts_orders_by_status_and_missing_receipts(place, admin):
    pending, confirmed, packed, receipted, cancelled = place(), place(), place(), place(), place()
    for order in (confirmed, packed, receipted):
        services.confirm_order(order, by=None)
    for order in (packed, receipted):
        services.pack_order(order, by=None)
    services.set_fiscal_receipt(receipted, by=None, fiscal_receipt_number="ABC-100")
    services.cancel_order(cancelled, by=None, reason="Kupac odustao")

    data = admin.get(SUMMARY).json()

    assert data == {
        "total": 5,
        "missing_receipt": 1,       # packed without a number; the receipted one and pending don't count
        "by_status": {"pending": 1, "confirmed": 1, "packed": 2, "shipped": 0, "delivered": 0,
                      "cancelled": 1, "returned": 0},
    }


def test_summary_missing_receipt_matches_the_list_filter(place, admin):
    """The tab's number and the list behind it come from the same condition."""
    for order in (place(), place()):
        services.confirm_order(order, by=None)
        services.pack_order(order, by=None)
    place()

    listed_count = admin.get(f"{URL}?missing_receipt=true").data["count"]
    assert admin.get(SUMMARY).json()["missing_receipt"] == listed_count == 2


def test_summary_has_every_status_even_at_zero(admin):
    """A new status added to Order.Status must show up here too (and in the serializer)."""
    data = admin.get(SUMMARY).json()
    assert set(data["by_status"]) == set(Order.Status.values)
    assert data["total"] == 0


def test_summary_needs_staff_and_view_permission(client_for, customer, staff_with):
    assert client_for(customer).get(SUMMARY).status_code == 403
    client, _ = staff_with()
    assert client.get(SUMMARY).status_code == 403
    client, _ = staff_with("view_order")
    assert client.get(SUMMARY).status_code == 200


def test_summary_is_one_query(place, admin, django_assert_num_queries):
    for _ in range(3):
        place()
    # 3 staff permission queries + one aggregate, however many orders there are
    with django_assert_num_queries(4):
        admin.get(SUMMARY)


# --- Stats (the dashboard's home page) ------------------------------------------------------

STATS = URL + "stats/"
BELGRADE = ZoneInfo("Europe/Belgrade")
NOW = datetime(2026, 12, 15, 12, 0, tzinfo=BELGRADE)
MAJICA, DUKS = D("2440.00"), D("4940.00")      # grand totals with 450 delivery


def placed_at(order, moment):
    """Move an order's created_at (auto_now_add can't be set on create)."""
    Order.objects.filter(pk=order.pk).update(created_at=moment)
    return order


def test_stats_counts_and_values_per_period(place):
    placed_at(place(), NOW - timedelta(hours=1))                     # today
    placed_at(place("duks"), NOW - timedelta(days=3))                # last 7 days
    placed_at(place(), NOW - timedelta(days=10))                     # this month
    placed_at(place("duks"), NOW - timedelta(days=20))               # 25 Nov: only in the daily series
    cancelled = placed_at(place("duks"), NOW - timedelta(hours=2))   # never counts
    services.cancel_order(cancelled, by=None, reason="Kupac odustao")

    stats = order_stats(NOW)

    assert stats["today"] == {"orders": 1, "value": MAJICA}
    assert stats["last_7_days"] == {"orders": 2, "value": MAJICA + DUKS}
    assert stats["this_month"] == {"orders": 3, "value": 2 * MAJICA + DUKS}
    assert sum(day["orders"] for day in stats["daily"]) == 4
    assert sum(day["value"] for day in stats["daily"]) == 2 * MAJICA + 2 * DUKS


def test_stats_days_follow_belgrade_time_not_utc(place):
    """00:30 in Belgrade is 23:30 UTC the day before; staff call that order today's."""
    placed_at(place(), datetime(2026, 12, 14, 23, 30, tzinfo=UTC))                    # 15 Dec 00:30 local
    placed_at(place("duks"), datetime(2026, 12, 14, 22, 30, tzinfo=UTC))               # 14 Dec 23:30 local

    stats = order_stats(NOW)

    assert stats["today"] == {"orders": 1, "value": MAJICA}
    days = {day["date"]: day for day in stats["daily"]}
    # By UTC dates, 14 Dec would have both orders.
    assert days[date(2026, 12, 14)] == {"date": date(2026, 12, 14), "orders": 1, "value": DUKS}
    assert days[date(2026, 12, 15)]["orders"] == 1


def test_stats_daily_has_30_days_oldest_first_with_zeros(place):
    placed_at(place(), NOW - timedelta(days=40))                     # too old for the series

    daily = order_stats(NOW)["daily"]

    assert len(daily) == 30
    assert daily[0]["date"] == date(2026, 11, 16)
    assert daily[-1]["date"] == date(2026, 12, 15)
    assert all(day["orders"] == 0 and day["value"] == 0 for day in daily)


def test_stats_month_starts_on_the_first_even_inside_the_last_7_days(place):
    early = datetime(2026, 12, 2, 9, 0, tzinfo=BELGRADE)
    placed_at(place(), datetime(2026, 11, 29, 9, 0, tzinfo=BELGRADE))

    stats = order_stats(early)

    assert stats["last_7_days"]["orders"] == 1      # 26 Nov to 2 Dec
    assert stats["this_month"]["orders"] == 0       # December only


def test_stats_money_with_couriers(place):
    """COD, shipped or delivered, not marked paid: the courier still has the cash."""
    shipped, delivered, paid, packed = place(), place("duks"), place(), place()
    for order in (shipped, delivered, paid, packed):
        services.confirm_order(order, by=None)
        services.pack_order(order, by=None)
    for number, order in enumerate((shipped, delivered, paid)):
        services.ship_order(order, by=None, tracking_number=f"DE{number}")
    for order in (delivered, paid):
        services.deliver_order(order, by=None)
    services.mark_paid(paid, by=None)

    assert order_stats()["with_couriers"] == {"orders": 2, "value": MAJICA + DUKS}


def test_stats_endpoint_returns_money_as_strings(place, admin):
    place()

    data = admin.get(STATS).json()

    assert data["today"] == {"orders": 1, "value": "2440.00"}
    assert data["with_couriers"] == {"orders": 0, "value": "0.00"}
    assert len(data["daily"]) == 30
    assert data["daily"][-1] == {"date": timezone.localdate().isoformat(), "orders": 1, "value": "2440.00"}


def test_stats_needs_staff_and_view_permission(client_for, customer, staff_with):
    assert client_for(customer).get(STATS).status_code == 403
    client, _ = staff_with()
    assert client.get(STATS).status_code == 403
    client, _ = staff_with("view_order")
    assert client.get(STATS).status_code == 200


def test_stats_is_two_queries(place, admin, django_assert_num_queries):
    for _ in range(3):
        place()
    # 3 staff permission queries + the totals + the daily series
    with django_assert_num_queries(5):
        admin.get(STATS)
