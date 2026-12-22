"""
End-to-end flows: whole journeys through the HTTP API, the way the shop frontend and
the staff dashboard will make them.

Each app has its own detailed tests. These check that the steps fit together: that
what one response gives (a cart token, a total, the link in an email) is what the
next request needs. Nothing here calls a service directly; only the shop's starting
data (a product, a shipping method, staff accounts) is created in Python.
"""
from decimal import Decimal
from urllib.parse import parse_qs, urlsplit

import pytest
from django.contrib.auth.models import Group
from django.core.management import call_command
from rest_framework.test import APIClient

from catalog.models import Inventory, Product
from catalog.services import create_product
from conftest import PASSWORD
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


class Browser:
    """One browser tab: keeps cookies, sends the CSRF token on unsafe requests (enforced,
    as in a real browser) and remembers the guest cart token, like the frontend will."""

    def __init__(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.csrf = self.client.get("/api/auth/csrf/").data["csrf_token"]
        self.cart_token = None

    def _headers(self, headers):
        sent = {"HTTP_X_CSRFTOKEN": self.csrf}
        if self.cart_token:
            sent["HTTP_X_CART_TOKEN"] = self.cart_token
        return {**sent, **{f"HTTP_{k.upper().replace('-', '_')}": v for k, v in headers.items()}}

    def get(self, path, **headers):
        return self.client.get(path, **self._headers(headers))

    def post(self, path, data=None, **headers):
        return self.client.post(path, data or {}, format="json", **self._headers(headers))

    def patch(self, path, data, **headers):
        return self.client.patch(path, data, format="json", **self._headers(headers))

    def delete(self, path, data=None, **headers):
        return self.client.delete(path, data or {}, format="json", **self._headers(headers))

    def log_in(self, email, password=PASSWORD):
        response = self.post("/api/auth/login/", {"email": email, "password": password})
        assert response.status_code == 200, response.data
        return response


@pytest.fixture
def shop(make_user):
    """What the client has set up before opening: one product, delivery, and staff in the real groups."""
    create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE, variants=[
        {"sku": "MAJ-M", "price": Decimal("1990.00"), "stock": 5, "attributes": {"size": "M"}},
        {"sku": "MAJ-L", "price": Decimal("1990.00"), "stock": 5, "attributes": {"size": "L"}},
    ])
    ShippingMethod.objects.create(name="Dostava na adresu", price=Decimal("450.00"), free_over=Decimal("5000.00"))

    call_command("setup_groups", stdout=None)
    staff = {}
    for name, email in [("Podrška", "podrska@example.com"), ("Magacin", "magacin@example.com"),
                        ("Administrator", "admin@example.com")]:
        user = make_user(email=email, is_staff=True)
        user.groups.add(Group.objects.get(name=name))
        staff[name] = email
    return staff


def staff_browser(email):
    browser = Browser()
    browser.log_in(email)
    return browser


def stock(sku):
    inventory = Inventory.objects.get(variant__sku=sku)
    return inventory.quantity, inventory.reserved_quantity


# --- A guest buys, the shop delivers -------------------------------------------------------

def test_guest_orders_and_the_shop_delivers(shop, mailoutbox, django_capture_on_commit_callbacks):
    guest = Browser()

    # Browse: the list leads to the product page, which has the variant ids.
    listing = guest.get("/api/products/")
    assert [p["slug"] for p in listing.data["results"]] == ["majica"]
    product = guest.get("/api/products/majica/").data
    size_m = next(v for v in product["variants"] if v["attributes"] == {"size": "M"})

    # Cart: the first add creates the cart and hands out the token the frontend keeps.
    added = guest.post("/api/cart/items/", {"variant": size_m["id"], "quantity": 2})
    assert added.status_code == 200, added.data
    guest.cart_token = added.data["token"]
    cart = guest.get("/api/cart/").data
    assert (cart["item_count"], cart["subtotal"]) == (2, "3980.00")

    # Checkout: the preview total is what the order must be placed with.
    method = guest.get("/api/shipping-methods/").data[0]
    preview = guest.post("/api/checkout/preview/", {"cart_id": cart["id"], "shipping_method": method["id"]})
    assert preview.status_code == 200, preview.data
    assert preview.data["grand_total"] == "4430.00"

    with django_capture_on_commit_callbacks(execute=True):
        placed = guest.post("/api/checkout/", {
            "cart_id": cart["id"], "email": "kupac@example.com", "phone": "060 1234567",
            "shipping_method": method["id"], "shipping_address": ADDRESS,
            "expected_total": preview.data["grand_total"],
        })
    assert placed.status_code == 201, placed.data
    order_number = placed.data["order_number"]
    assert stock("MAJ-M") == (3, 0)                                   # sold at checkout, not at shipping
    assert guest.get("/api/cart/").data["items"] == []                # the cart became the order

    # The confirmation email's link opens the order on another device: the token is after #.
    confirmation = mailoutbox[-1]
    assert confirmation.to == ["kupac@example.com"] and order_number in confirmation.subject
    link = next(line for line in confirmation.body.splitlines() if "/porudzbina#" in line)
    order_token = link.strip().split("#", 1)[1]
    phone = Browser()

    def guest_view():
        response = phone.get("/api/orders/guest/", **{"X-Order-Token": order_token})
        assert response.status_code == 200, response.data
        return response.data

    seen = guest_view()
    assert (seen["order_number"], seen["status"], seen["payment_status"]) == (order_number, "pending", "unpaid")
    assert seen["email"] == "k***@example.com" and "phone" not in seen

    # The shop works the order, each person with only their own group's permissions.
    order_url = f"/api/staff/orders/{order_number}/"
    support = staff_browser(shop["Podrška"])
    warehouse = staff_browser(shop["Magacin"])
    admin = staff_browser(shop["Administrator"])

    assert support.post(order_url + "pack/").status_code == 403           # support doesn't pack
    response = support.post(order_url + "confirm/", {"note": "Potvrđeno telefonom"})
    assert response.status_code == 200, response.data
    assert guest_view()["status"] == "confirmed"

    assert warehouse.post(order_url + "pack/", {"fiscal_receipt_number": "FR-2026-0001"}).status_code == 200
    with django_capture_on_commit_callbacks(execute=True):
        shipped = warehouse.post(order_url + "ship/", {"tracking_number": "DE123456789RS"})
    assert shipped.status_code == 200, shipped.data
    assert stock("MAJ-M") == (3, 0)                                   # shipping doesn't touch stock again
    shipped_mail = mailoutbox[-1]
    assert "je poslata" in shipped_mail.subject and "DE123456789RS" in shipped_mail.body
    assert guest_view()["status"] == "shipped"

    assert warehouse.post(order_url + "mark-paid/").status_code == 403    # money is the admin's job
    assert warehouse.post(order_url + "deliver/").status_code == 200
    paid = admin.post(order_url + "mark-paid/", {"note": "Isplata kurirske službe"})
    assert paid.status_code == 200, paid.data
    assert paid.data["allowed_actions"] == ["return", "fiscal_receipt", "note"]

    seen = guest_view()
    assert (seen["status"], seen["payment_status"]) == ("delivered", "paid")
    assert len(mailoutbox) == 2                                       # confirmation and shipped, nothing else


# --- A visitor becomes a customer, uses a code, and the order is cancelled -----------------

CHECKOUT_FIELDS = ("full_name", "line1", "line2", "city", "postal_code", "country")


def test_customer_registers_orders_with_a_code_and_the_shop_cancels(shop, mailoutbox,
                                                                   django_capture_on_commit_callbacks):
    admin = staff_browser(shop["Administrator"])
    created = admin.post("/api/staff/discount-codes/", {"code": "ZIMA10", "type": "percentage", "value": "10",
                                                        "usage_limit": 1})
    assert created.status_code == 201, created.data
    code_url = f"/api/staff/discount-codes/{created.data['id']}/"

    # Shopping as a guest first.
    visitor = Browser()
    product = visitor.get("/api/products/majica/").data
    size_m = next(v for v in product["variants"] if v["attributes"] == {"size": "M"})
    visitor.cart_token = visitor.post("/api/cart/items/", {"variant": size_m["id"], "quantity": 2}).data["token"]

    # Registering logs them in; the guest cart then moves into the account.
    with django_capture_on_commit_callbacks(execute=True):
        registered = visitor.post("/api/auth/register/", {"first_name": "Ana", "last_name": "Anić",
                                                          "email": "ana@example.com", "password": PASSWORD})
    assert registered.status_code == 201, registered.data
    assert mailoutbox[-1].to == ["ana@example.com"]                   # the verification email
    merged = visitor.post("/api/cart/merge/")
    assert merged.status_code == 200, merged.data
    assert [(i["sku"], i["quantity"]) for i in merged.data["items"]] == [("MAJ-M", 2)]
    assert merged.data["token"] is None                              # an account's cart has no token
    visitor.cart_token = None                                         # the frontend forgets it
    cart = visitor.get("/api/cart/").data
    assert cart["item_count"] == 2

    # A saved address, filled into checkout by the frontend.
    saved = visitor.post("/api/auth/addresses/", {**ADDRESS, "full_name": "Ana Anić", "label": "Kuća",
                                                  "is_default_shipping": True})
    assert saved.status_code == 201, saved.data
    address = {field: visitor.get("/api/auth/addresses/").data["results"][0][field] for field in CHECKOUT_FIELDS}

    method = visitor.get("/api/shipping-methods/").data[0]
    preview = visitor.post("/api/checkout/preview/", {"cart_id": cart["id"], "shipping_method": method["id"],
                                                      "discount_code": "zima10"})
    assert preview.status_code == 200, preview.data
    assert (preview.data["discount_total"], preview.data["grand_total"]) == ("398.00", "4032.00")

    with django_capture_on_commit_callbacks(execute=True):
        placed = visitor.post("/api/checkout/", {
            "cart_id": cart["id"], "phone": "060 7654321",              # no email: the account's is used
            "shipping_method": method["id"], "shipping_address": address,
            "discount_code": "zima10", "expected_total": preview.data["grand_total"],
        })
    assert placed.status_code == 201, placed.data
    order_number = placed.data["order_number"]
    assert (placed.data["email"], placed.data["discount_code"], placed.data["guest_token"]) == \
        ("ana@example.com", "ZIMA10", None)                           # customers need no guest link
    assert mailoutbox[-1].to == ["ana@example.com"] and f"/nalog/porudzbine/{order_number}" in mailoutbox[-1].body
    assert stock("MAJ-M") == (3, 0)

    # The order is in their account; the one-use code is now used up for everyone else.
    mine = visitor.get("/api/orders/").data
    assert [o["order_number"] for o in mine["results"]] == [order_number]
    assert visitor.get(f"/api/orders/{order_number}/").data["shipping_address"]["full_name"] == "Ana Anić"
    assert admin.get(code_url).data["times_used"] == 1
    other = Browser()
    other.cart_token = other.post("/api/cart/items/", {"variant": size_m["id"]}).data["token"]
    other_cart = other.get("/api/cart/").data
    refused = other.post("/api/checkout/preview/", {"cart_id": other_cart["id"], "shipping_method": method["id"],
                                                    "discount_code": "ZIMA10"})
    assert (refused.status_code, refused.data["code"]) == (400, "discount_used_up")

    # Support cancels after a call: stock and the code's use come back, the customer is told.
    support = staff_browser(shop["Podrška"])
    with django_capture_on_commit_callbacks(execute=True):
        cancelled = support.post(f"/api/staff/orders/{order_number}/cancel/", {"reason": "Kupac odustao telefonom"})
    assert cancelled.status_code == 200, cancelled.data
    assert stock("MAJ-M") == (5, 0)
    assert admin.get(code_url).data["times_used"] == 0
    assert "otkazana" in mailoutbox[-1].subject and "Kupac odustao" not in mailoutbox[-1].body
    assert visitor.get(f"/api/orders/{order_number}/").data["status"] == "cancelled"
    again = other.post("/api/checkout/preview/", {"cart_id": other_cart["id"], "shipping_method": method["id"],
                                                  "discount_code": "ZIMA10"})
    assert again.status_code == 200, again.data                       # usable again


# --- Returns: a withdrawal after payment, and a package that never arrived -----------------

def place_guest_order(variant_id, quantity):
    """A guest checkout in a fresh browser; returns the order number and the guest's order token."""
    guest = Browser()
    guest.cart_token = guest.post("/api/cart/items/", {"variant": variant_id, "quantity": quantity}).data["token"]
    cart = guest.get("/api/cart/").data
    method = guest.get("/api/shipping-methods/").data[0]
    total = guest.post("/api/checkout/preview/", {"cart_id": cart["id"], "shipping_method": method["id"]})
    placed = guest.post("/api/checkout/", {
        "cart_id": cart["id"], "email": "kupac@example.com", "phone": "060 1234567",
        "shipping_method": method["id"], "shipping_address": ADDRESS, "expected_total": total.data["grand_total"],
    })
    assert placed.status_code == 201, placed.data
    return placed.data["order_number"], placed.data["guest_token"]


def test_returns_refunds_and_stock_history(shop):
    product = Browser().get("/api/products/majica/").data
    size_l = next(v for v in product["variants"] if v["attributes"] == {"size": "L"})
    support = staff_browser(shop["Podrška"])
    warehouse = staff_browser(shop["Magacin"])
    admin = staff_browser(shop["Administrator"])

    def ship(order_url, tracking):
        assert support.post(order_url + "confirm/").status_code == 200
        assert warehouse.post(order_url + "pack/", {"fiscal_receipt_number": f"FR-{tracking}"}).status_code == 200
        assert warehouse.post(order_url + "ship/", {"tracking_number": tracking}).status_code == 200

    # 1. Delivered and paid, then the customer withdraws (14 days) and gets the money back.
    kept_number, kept_token = place_guest_order(size_l["id"], 2)
    kept = f"/api/staff/orders/{kept_number}/"
    ship(kept, "DE000000001RS")
    assert warehouse.post(kept + "deliver/").status_code == 200
    assert admin.post(kept + "mark-paid/").status_code == 200
    assert stock("MAJ-L") == (3, 0)

    returned = warehouse.post(kept + "return/", {"note": "Odustanak u roku od 14 dana"})
    assert returned.status_code == 200, returned.data
    assert stock("MAJ-L") == (5, 0)                                   # back on the shelf
    assert "mark_refunded" in returned.data["allowed_actions"]
    assert "fiscal_receipt" in returned.data["allowed_actions"]       # for the refund receipt
    assert warehouse.post(kept + "mark-refunded/").status_code == 403    # money is the admin's job
    refunded = admin.post(kept + "mark-refunded/", {"note": "Uplaćeno na račun kupca"})
    assert refunded.status_code == 200, refunded.data
    assert (refunded.data["status"], refunded.data["payment_status"]) == ("returned", "refunded")
    assert [e["type"] for e in refunded.data["events"]].count("payment_changed") == 2   # paid, then refunded
    seen = Browser().get("/api/orders/guest/", **{"X-Order-Token": kept_token}).data
    assert (seen["status"], seen["payment_status"]) == ("returned", "refunded")

    # 2. Shipped, never delivered, and back damaged: no cash was collected, so nothing to refund.
    lost_number, _ = place_guest_order(size_l["id"], 1)
    lost = f"/api/staff/orders/{lost_number}/"
    ship(lost, "DE000000002RS")
    back = warehouse.post(lost + "return/", {"restock": False, "note": "Kupac nije preuzeo, kutija oštećena"})
    assert back.status_code == 200, back.data
    assert back.data["payment_status"] == "unpaid"
    assert back.data["payments"][0]["status"] == "failed"
    assert back.data["shipments"][0]["status"] == "returned"
    assert not {"mark_paid", "mark_refunded"} & set(back.data["allowed_actions"])
    assert admin.post(lost + "mark-paid/").status_code == 409
    assert stock("MAJ-L") == (4, 0)                                   # damaged, not restocked

    # The variant's history, as staff see it, explains every unit.
    history = warehouse.get(f"/api/staff/variants/{size_l['id']}/stock-history/").data["results"]
    assert sum(m["quantity_change"] for m in history) == 4
    assert sorted(m["reason"] for m in history) == ["received", "reservation", "reservation", "return",
                                                    "sale", "sale"]


# --- An account's life: reset, two devices, logout, deletion --------------------------------

NEW_PASSWORD = "Jesenja-Kisa-2026"
THIRD_PASSWORD = "Zimski-Vetar-2027"


def login_cookies(browser):
    """The values in the login cookies: what someone who copied them (malware, a shared computer) holds."""
    return browser.client.cookies["access_token"].value, browser.client.cookies["refresh_token"].value


def test_account_reset_sessions_logout_and_deletion(shop, mailoutbox, django_capture_on_commit_callbacks):
    thief = APIClient()                    # never logs in: only uses tokens copied from the customer

    def thief_reads_account(access):
        return thief.get("/api/auth/me/", HTTP_AUTHORIZATION=f"Bearer {access}").status_code

    def thief_refreshes(refresh):
        return thief.post("/api/auth/token/refresh/", {"refresh": refresh}, format="json").status_code

    # Registers on the laptop and orders.
    laptop = Browser()
    with django_capture_on_commit_callbacks(execute=True):
        registered = laptop.post("/api/auth/register/", {"first_name": "Mila", "last_name": "Milić",
                                                         "email": "mila@example.com", "password": PASSWORD})
    assert registered.status_code == 201, registered.data
    product = laptop.get("/api/products/majica/").data
    size_m = next(v for v in product["variants"] if v["attributes"] == {"size": "M"})
    assert laptop.post("/api/cart/items/", {"variant": size_m["id"]}).status_code == 200
    cart = laptop.get("/api/cart/").data
    method = laptop.get("/api/shipping-methods/").data[0]
    total = laptop.post("/api/checkout/preview/", {"cart_id": cart["id"], "shipping_method": method["id"]})
    placed = laptop.post("/api/checkout/", {
        "cart_id": cart["id"], "phone": "060 1112223", "shipping_method": method["id"],
        "shipping_address": ADDRESS, "expected_total": total.data["grand_total"],
    })
    assert placed.status_code == 201, placed.data
    order_number = placed.data["order_number"]

    # 1. Someone copies the laptop's tokens. The customer resets the password from the phone.
    stolen_access, stolen_refresh = login_cookies(laptop)
    assert thief_reads_account(stolen_access) == 200
    phone = Browser()
    assert phone.post("/api/auth/password-reset/", {"email": "mila@example.com"}).status_code == 200
    link = next(line for line in mailoutbox[-1].body.splitlines() if "/nalog/nova-lozinka#" in line)
    query = parse_qs(urlsplit(link.strip()).fragment)   # uid and token are after #, never in the query
    reset = {"uid": query["uid"][0], "token": query["token"][0], "password": NEW_PASSWORD}
    confirmed = phone.post("/api/auth/password-reset/confirm/", reset)
    assert confirmed.status_code == 200, confirmed.data
    assert phone.post("/api/auth/password-reset/confirm/", reset).status_code == 400   # the link works once

    assert thief_reads_account(stolen_access) == 401          # the password fingerprint no longer matches
    assert thief_refreshes(stolen_refresh) == 401             # blacklisted by the reset
    assert laptop.get("/api/auth/me/").status_code == 401     # the customer's own old session ends too
    assert phone.post("/api/auth/login/", {"email": "mila@example.com", "password": PASSWORD}).status_code == 401
    phone.log_in("mila@example.com", NEW_PASSWORD)

    # 2. Rotation: each refresh replaces the refresh token, and the replaced one is dead.
    replaced = login_cookies(phone)[1]
    assert phone.post("/api/auth/token/refresh/").status_code == 200
    assert login_cookies(phone)[1] != replaced
    assert phone.get("/api/auth/me/").status_code == 200
    assert thief_refreshes(replaced) == 401

    # 3. Logged in on both devices; changing the password on the phone logs the laptop out.
    laptop.log_in("mila@example.com", NEW_PASSWORD)
    changed = phone.post("/api/auth/password-change/", {"old_password": NEW_PASSWORD,
                                                        "new_password": THIRD_PASSWORD})
    assert changed.status_code == 200, changed.data
    assert phone.get("/api/auth/me/").status_code == 200      # this device got a fresh pair
    assert laptop.get("/api/auth/me/").status_code == 401
    assert laptop.post("/api/auth/token/refresh/").status_code == 401

    # 4. Logout clears the cookies and kills the refresh token, even a copy of it.
    phone_refresh = login_cookies(phone)[1]
    assert phone.post("/api/auth/token/logout/").status_code == 200
    assert phone.get("/api/auth/me/").status_code == 401
    assert thief_refreshes(phone_refresh) == 401

    # 5. Deleting the account needs the password, and nothing of the login survives it.
    phone.log_in("mila@example.com", THIRD_PASSWORD)
    last_access = login_cookies(phone)[0]
    assert phone.delete("/api/auth/me/", {"password": NEW_PASSWORD}).status_code == 400
    assert phone.delete("/api/auth/me/", {"password": THIRD_PASSWORD}).status_code == 204
    assert login_cookies(phone) == ("", "")
    assert thief_reads_account(last_access) == 401
    assert Browser().post("/api/auth/login/", {"email": "mila@example.com",
                                               "password": THIRD_PASSWORD}).status_code == 401

    # 6. The order stays, with its own copy of the contact details, and the shop still ships it.
    support = staff_browser(shop["Podrška"])
    warehouse = staff_browser(shop["Magacin"])
    order_url = f"/api/staff/orders/{order_number}/"
    order = support.get(order_url).data
    assert order["customer_account"] is None
    assert (order["email"], order["phone"], order["shipping_address"]["full_name"]) == \
        ("mila@example.com", "+381601112223", "Marko Petrović")
    assert support.post(order_url + "confirm/").status_code == 200
    assert warehouse.post(order_url + "pack/", {"fiscal_receipt_number": "FR-2026-0099"}).status_code == 200
    with django_capture_on_commit_callbacks(execute=True):
        assert warehouse.post(order_url + "ship/", {"tracking_number": "DE000000003RS"}).status_code == 200

    # The shipped email now carries a guest link (the account page is gone), and it works.
    shipped_mail = mailoutbox[-1]
    assert shipped_mail.to == ["mila@example.com"]
    link = next(line for line in shipped_mail.body.splitlines() if "/porudzbina#" in line)
    seen = Browser().get("/api/orders/guest/", **{"X-Order-Token": link.strip().split("#", 1)[1]})
    assert seen.status_code == 200, seen.data
    assert (seen.data["order_number"], seen.data["status"]) == (order_number, "shipped")
