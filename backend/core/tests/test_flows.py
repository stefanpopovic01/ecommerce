"""
End-to-end flows: whole journeys through the HTTP API, the way the shop frontend and
the staff dashboard will make them.

Each app has its own detailed tests. These check that the steps fit together: that
what one response gives (a cart token, a total, the link in an email) is what the
next request needs. Nothing here calls a service directly; only the shop's starting
data (a product, a shipping method, staff accounts) is created in Python.
"""
from decimal import Decimal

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
    link = next(line for line in confirmation.body.splitlines() if "/orders/guest#" in line)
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
